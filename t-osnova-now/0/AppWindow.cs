using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace T;

// Окно приложения: рамка без полей, на весь экран, внутри — WebView2,
// показывающий папку app как сайт https://tetrad.local.
public class AppWindow : Form
{
	// Запасной цвет стола — светлой темы; дальше окно красит тема с прошлой сессии.
	private static readonly Color DeskColor = Color.FromArgb(230, 233, 240);

	private readonly WebView2 _web;
	private string? _downloadName;     // имя файла выгрузки — страница сообщает перед скачиванием
	private bool _closeApproved;       // закрытие согласовано: черновик записан
	private bool _flushing;            // идёт запись черновика перед закрытием
	private FormWindowState _lastState = FormWindowState.Normal;

	// Окно без рамки, но с возможностью разворачиваться на весь экран.
	protected override CreateParams CreateParams
	{
		get
		{
			CreateParams createParams = base.CreateParams;
			createParams.Style |= 131072;
			createParams.Style |= 524288;
			return createParams;
		}
	}

	// Цвет стола в формате #rrggbb — из темы, которую выбрала страница.
	private static bool TryParseColor(string? text, out Color color)
	{
		color = DeskColor;
		if (string.IsNullOrEmpty(text) || text.Length != 7 || text[0] != '#') return false;
		try
		{
			color = Color.FromArgb(Convert.ToInt32(text.Substring(1, 2), 16), Convert.ToInt32(text.Substring(3, 2), 16), Convert.ToInt32(text.Substring(5, 2), 16));
			return true;
		}
		catch (FormatException)
		{
			return false;
		}
	}

	// Цвет стола берётся из темы, записанной при прошлом запуске: окно и
	// браузерный фон совпадают с темой до того, как страница успеет загрузиться.
	private Color BackdropColor()
	{
		try
		{
			string path = Path.Combine(Program.DataDir, "theme.json");
			if (File.Exists(path))
			{
				using JsonDocument document = JsonDocument.Parse(File.ReadAllText(path));
				if (TryParseColor(document.RootElement.GetProperty("bg").GetString(), out Color color)) return color;
			}
		}
		catch
		{
		}
		return DeskColor;
	}

	private void ApplyTheme(string? bg)
	{
		if (!TryParseColor(bg, out Color color)) return;
		BackColor = color;
		_web.BackColor = color;
		_web.DefaultBackgroundColor = color;
		Directory.CreateDirectory(Program.DataDir);
		File.WriteAllText(Path.Combine(Program.DataDir, "theme.json"), JsonSerializer.Serialize(new { bg }));
	}

	// Перед закрытием страница успевает записать черновик и план: иначе
	// последние доли секунды набора остаются только в редакторе. Ждём
	// недолго; при завершении работы Windows закрываем сразу.
	protected override async void OnFormClosing(FormClosingEventArgs e)
	{
		if (_closeApproved || _web.CoreWebView2 == null || e.CloseReason == CloseReason.WindowsShutDown)
		{
			base.OnFormClosing(e);
			return;
		}
		e.Cancel = true;
		if (_flushing) return;
		_flushing = true;
		try
		{
			Task flush = _web.ExecuteScriptAsync("window.__tetrFlush ? window.__tetrFlush() : null");
			await Task.WhenAny(flush, Task.Delay(1500));
		}
		catch (Exception ex)
		{
			Program.Log("flush: " + ex.Message);
		}
		_closeApproved = true;
		Close();
	}

	// Разрешения выдаются только страницам самого приложения.
	private static bool IsOwnPage(string? uri)
	{
		return !string.IsNullOrEmpty(uri) && uri.StartsWith("https://tetrad.local/", StringComparison.Ordinal);
	}

	// Долго свёрнутое окно: Chromium перестаёт отдавать кадры, и на возврате
	// экран остаётся пустым — виден только цвет стола, ввод не отвечает.
	// Подгоняем размер WebView на пиксель туда-обратно: контроллер
	// перестраивает поверхность и рисует заново. Дёшево и без потери текста.
	private void NudgeWebView()
	{
		if (_web.CoreWebView2 == null) return;
		try
		{
			Size size = _web.Size;
			_web.Size = new Size(size.Width + 1, size.Height);
			_web.Size = size;
			_web.Invalidate();
			Program.Log("web: поверхность перестроена после свёртывания");
		}
		catch (Exception ex)
		{
			Program.Log("nudge: " + ex.Message);
		}
	}

	private void OnWindowResize(object? sender, EventArgs e)
	{
		if (_lastState == FormWindowState.Minimized && WindowState != FormWindowState.Minimized)
		{
			Program.Log("window: вернулись из свёрнутого");
			NudgeWebView();
		}
		_lastState = WindowState;
	}

	public AppWindow()
	{
		Program.Log("appwindow ctor");
		Text = "T";
		Color color = (BackColor = BackdropColor());
		// Окно показывается сразу, ещё до готовности WebView2: долгий старт
		// браузерного процесса не должен выглядеть как зависшее приложение.
		Opacity = 1.0;
		ClientSize = new Size(1280, 800);
		StartPosition = FormStartPosition.CenterScreen;
		string iconPath = Path.Combine(Program.BaseDir, "app.ico");
		if (File.Exists(iconPath))
		{
			Icon = new Icon(iconPath);
		}
		FormBorderStyle = FormBorderStyle.None;
		MaximizedBounds = Screen.PrimaryScreen.WorkingArea;
		WindowState = FormWindowState.Maximized;
		_web = new WebView2
		{
			Dock = DockStyle.Fill,
			BackColor = color,
			DefaultBackgroundColor = color
		};
		Controls.Add(_web);
		Program.Log("ctor: web added");
		Resize += OnWindowResize;
		Load += async delegate
		{
			try
			{
				await InitWeb();
			}
			catch (Exception ex)
			{
				Program.Log("init: " + ex);
				MessageBox.Show(this, "Не удалось инициализировать WebView2." + Environment.NewLine + Environment.NewLine + ex.Message + Environment.NewLine + Environment.NewLine + "Обычно помогает установка Microsoft Edge WebView2 Runtime (evergreen). Подробности — в журнале userdata_keep\\data\\log.txt.", "T — ошибка WebView2", MessageBoxButtons.OK, MessageBoxIcon.Hand);
			}
		};
	}

	private async Task InitWeb()
	{
		Stopwatch clock = Stopwatch.StartNew();
		// Если рядом лежит собственная копия среды WebView2 — берём её.
		string bundledRuntime = Path.Combine(Program.BaseDir, "WebView2Runtime");
		CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(Directory.Exists(bundledRuntime) ? bundledRuntime : null, Program.WebDataDir, new CoreWebView2EnvironmentOptions
		{
			Language = "ru-RU"
		});
		Program.Log("web: environment " + clock.ElapsedMilliseconds + " ms");
		await _web.EnsureCoreWebView2Async(environment);
		Program.Log("web: core " + clock.ElapsedMilliseconds + " ms");
		_web.DefaultBackgroundColor = BackdropColor();
		CoreWebView2 core = _web.CoreWebView2;
		// Файлы приложения обновляются на диске: не позволяем старому UI
		// оставаться в HTTP-кэше или под контролем прежнего service worker.
		// IndexedDB, LocalStorage, документы и настройки здесь не затрагиваются.
		// Чистка ждётся не дольше трёх секунд: если кэш большой, она
		// дочищается в фоне и не задерживает появление страницы.
		Task clear = core.Profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.DiskCache | CoreWebView2BrowsingDataKinds.CacheStorage | CoreWebView2BrowsingDataKinds.ServiceWorkers);
		await Task.WhenAny(clear, Task.Delay(3000));
		Program.Log("web: cache " + clock.ElapsedMilliseconds + " ms" + (clear.IsCompleted ? "" : " (дочищается в фоне)"));
		core.SetVirtualHostNameToFolderMapping("tetrad.local", Program.AppDir, CoreWebView2HostResourceAccessKind.Allow);
		// Внешние окна и ссылки не открываются: приложение не ходит в интернет.
		core.NewWindowRequested += (_, e) => e.Handled = true;
		core.PermissionRequested += (_, e) =>
		{
			Program.Log("permission: " + e.PermissionKind.ToString() + " ← " + e.Uri);
			// Микрофон нужен локальной диктовке (звук не покидает компьютер).
			// Разрешаем ему без вопроса, но только с наших же страниц.
			if (e.PermissionKind == CoreWebView2PermissionKind.Microphone && IsOwnPage(e.Uri))
			{
				e.State = CoreWebView2PermissionState.Allow;
			}
		};
		core.WebMessageReceived += (_, e) => OnPageMessage(e.WebMessageAsJson);
		core.NavigationStarting += (_, e) =>
		{
			// Открывается только сайт приложения.
			if (new Uri(e.Uri).Host != "tetrad.local")
			{
				e.Cancel = true;
			}
		};
		core.DownloadStarting += (_, e) => OnDownloadStarting(e);
		core.NavigationCompleted += async delegate
		{
			try
			{
				Program.Log("web viewport: " + await core.ExecuteScriptAsync("JSON.stringify({w:innerWidth,h:innerHeight,dpr:devicePixelRatio})"));
			}
			catch
			{
			}
		};
		core.Settings.AreDefaultContextMenusEnabled = true;
		core.Settings.IsZoomControlEnabled = false;
		core.Settings.AreBrowserAcceleratorKeysEnabled = false;
		core.ContextMenuRequested += (_, e) =>
		{
			e.MenuItems.Clear();
			e.Handled = true;
		};
		// Мост JS↔C#: страница вызывает его методы через window.TetrSite.
		core.AddHostObjectToScript("TetrSite", new TetrSiteHost());
		core.NavigationCompleted += async delegate
		{
			try
			{
				await core.ExecuteScriptAsync("window.TetrSite = window.chrome.webview.hostObjects.sync.TetrSite;");
				core.PostWebMessageAsJson("{\"cmd\":\"tetr\"}");
				Program.Log("tetr: assigned");
			}
			catch (Exception ex)
			{
				Program.Log("tetr assign: " + ex.Message);
			}
		};
		_web.Source = new Uri("https://tetrad.local/index.html");
		Program.Log("web: source set " + clock.ElapsedMilliseconds + " ms");
	}

	// Сообщения страницы: имя выгрузки, выход, цвет темы, строка журнала.
	private void OnPageMessage(string json)
	{
		try
		{
			using JsonDocument document = JsonDocument.Parse(json);
			JsonElement root = document.RootElement;
			if (!root.TryGetProperty("cmd", out JsonElement command) || command.ValueKind != JsonValueKind.String) return;
			string? cmd = command.GetString();
			if (cmd == "download-name" && StringProperty(root, "name", out string? fileName))
			{
				_downloadName = Path.GetFileName(fileName);
			}
			else if (cmd == "exit")
			{
				Program.Log("exit requested from page");
				// Страница записала черновик до этой команды — закрываем без ожидания.
				_closeApproved = true;
				BeginInvoke(Close);
			}
			else if (cmd == "log" && StringProperty(root, "msg", out string? message))
			{
				// Ошибки и ход работы страницы — в общий журнал: иначе их не увидеть.
				Program.Log("page: " + message);
			}
			else if (cmd == "theme" && StringProperty(root, "bg", out string? bg))
			{
				ApplyTheme(bg);
			}
		}
		catch
		{
		}
	}

	private static bool StringProperty(JsonElement root, string name, out string? value)
	{
		if (root.TryGetProperty(name, out JsonElement property) && property.ValueKind == JsonValueKind.String)
		{
			value = property.GetString();
			return true;
		}
		value = null;
		return false;
	}

	// Выгрузка: страница скачивает файл, человек выбирает, куда его положить.
	private void OnDownloadStarting(CoreWebView2DownloadStartingEventArgs e)
	{
		e.Handled = true;
		string fileName = Path.GetFileName(_downloadName ?? e.ResultFilePath);
		_downloadName = null;
		if (string.IsNullOrWhiteSpace(fileName))
		{
			fileName = "файл";
		}
		SaveFileDialog dialog = new SaveFileDialog
		{
			FileName = fileName,
			InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.Personal),
			Filter = "Все файлы (*.*)|*.*|Текст (*.txt)|*.txt|Markdown (*.md)|*.md|Word (*.docx)|*.docx|PDF (*.pdf)|*.pdf"
		};
		try
		{
			if (dialog.ShowDialog(this) == DialogResult.OK)
			{
				Program.Log("download: " + dialog.FileName);
				e.ResultFilePath = dialog.FileName;
			}
			else
			{
				e.Cancel = true;
			}
		}
		finally
		{
			((IDisposable)dialog)?.Dispose();
		}
	}
}
