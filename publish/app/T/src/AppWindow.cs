using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace T;

// Главное окно: WebView2 + локальный сайт из app\.
// Окно без системной рамки и заголовка (как в «Замечательно»):
// остаётся только содержимое страницы.
public class AppWindow : Form
{
    private static readonly Color InkColor = Color.FromArgb(23, 20, 16);
    private WebView2 _web = null!;

    // Цвет «до страницы»: выбранный в приложении оттенок, сохранённый страницей
    // в data\theme.json при прошлых запусках — чтобы старт не мигал тёмным дефолтом.
    private static Color BackdropColor()
    {
        try
        {
            var path = Path.Combine(Program.BaseDir, "data", "theme.json");
            if (File.Exists(path))
            {
                using var doc = System.Text.Json.JsonDocument.Parse(File.ReadAllText(path));
                var raw = doc.RootElement.GetProperty("bg").GetString();
                if (!string.IsNullOrEmpty(raw) && raw.Length == 7 && raw[0] == '#')
                    return Color.FromArgb(
                        Convert.ToInt32(raw.Substring(1, 2), 16),
                        Convert.ToInt32(raw.Substring(3, 2), 16),
                        Convert.ToInt32(raw.Substring(5, 2), 16));
            }
        }
        catch { }
        return InkColor;
    }

    public AppWindow()
    {
        Program.Log("appwindow ctor");
        Text = "T";
        var backdrop = BackdropColor();
        BackColor = backdrop;
        // Окно невидимо, пока страница не готова: человек видит рабочий стол,
        // а потом сразу приложение в его цвете — без мелькания фона.
        Opacity = 0;
        ClientSize = new Size(1280, 800);
        StartPosition = FormStartPosition.CenterScreen;
        var iconPath = Path.Combine(Program.BaseDir, "app.ico");
        if (File.Exists(iconPath)) Icon = new Icon(iconPath);
        FormBorderStyle = FormBorderStyle.None;
        MaximizedBounds = Screen.PrimaryScreen!.WorkingArea;
        WindowState = FormWindowState.Maximized;

        _web = new WebView2
        {
            Dock = DockStyle.Fill,
            BackColor = backdrop,
            DefaultBackgroundColor = backdrop,
        };
        Controls.Add(_web);
        Program.Log("ctor: web added");
        Load += async (_, _) =>
        {
            try
            {
                await InitWeb();
            }
            catch (Exception ex)
            {
                // Без этого при отсутствии WebView2 Runtime окно оставалось пустым.
                Program.Log("init: " + ex);
                Opacity = 1;
                MessageBox.Show(
                    this,
                    "Не удалось инициализировать WebView2." + Environment.NewLine + Environment.NewLine +
                    ex.Message + Environment.NewLine + Environment.NewLine +
                    "Обычно помогает установка Microsoft Edge WebView2 Runtime (evergreen). " +
                    "Подробности — в журнале data\\log.txt.",
                    "T — ошибка WebView2",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Hand);
            }
        };
    }

    // Безрамочное окно (FormBorderStyle.None): без этих стилей Windows считает,
    // что окно нельзя свернуть, и кнопка на панели задач только активирует его.
    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.Style |= 0x00020000; // WS_MINIMIZEBOX
            cp.Style |= 0x00080000; // WS_SYSMENU
            return cp;
        }
    }

    private async Task InitWeb()
    {
        var envBase = Path.Combine(Program.BaseDir, "WebView2Runtime");
        var env = await CoreWebView2Environment.CreateAsync(
            Directory.Exists(envBase) ? envBase : null,
            userDataFolder: Path.Combine(Program.BaseDir, "runtime-data"),
            options: new CoreWebView2EnvironmentOptions
            {
                // Язык проверки орфографии. Словарь "ru" лежит в профиле
                // (runtime-data\EBWebView\Default\Dictionaries), служба ожидает "ru-RU".
                Language = "ru-RU"
            });
        await _web.EnsureCoreWebView2Async(env);
        _web.DefaultBackgroundColor = BackdropColor();

        var core = _web.CoreWebView2;

        core.SetVirtualHostNameToFolderMapping(
            "tetrad.local", Program.AppDir, CoreWebView2HostResourceAccessKind.Allow);

        core.NewWindowRequested += (_, e) => e.Handled = true;

        // Микрофон и прочие разрешения: WebView2 показывает своё окно запроса.
        // Мы только пишем в журнал, чтобы было видно, что запрос доходит.
        core.PermissionRequested += (_, e) =>
        {
            Program.Log("permission: " + e.PermissionKind + " ← " + e.Uri);
        };

        // Мост страница → обёртка: {"cmd":"exit"} — сохранённый выход из приложения.
        core.WebMessageReceived += (_, e) =>
        {
            try
            {
                using var doc = System.Text.Json.JsonDocument.Parse(e.WebMessageAsJson);
                var root = doc.RootElement;
                if (root.TryGetProperty("cmd", out var cmd) &&
                    cmd.ValueKind == System.Text.Json.JsonValueKind.String)
                {
                    var name = cmd.GetString();
                    if (name == "exit")
                    {
                        Program.Log("exit requested from page");
                        BeginInvoke(Close);
                    }
                    else if (name == "theme")
                    {
                        // Страница сообщает свой фоновый цвет — сохраним для следующего старта.
                        if (root.TryGetProperty("bg", out var bg) && bg.ValueKind == System.Text.Json.JsonValueKind.String)
                        {
                            Directory.CreateDirectory(Path.Combine(Program.BaseDir, "data"));
                            File.WriteAllText(
                                Path.Combine(Program.BaseDir, "data", "theme.json"),
                                System.Text.Json.JsonSerializer.Serialize(new { bg = bg.GetString() }));
                        }
                    }
                }
            }
            catch { }
        };
        core.NavigationStarting += (_, e) =>
        {
            var uri = new Uri(e.Uri);
            if (uri.Host != "tetrad.local") e.Cancel = true;
        };

        // Любая выгрузка — через окно «Сохранить как»: человек сам выбирает
        // место (Рабочий стол, Документы, флешка). Отказался — скачивания нет.
        core.DownloadStarting += (_, e) =>
        {
            e.Handled = true;
            var suggested = Path.GetFileName(new Uri(e.ResultFilePath).LocalPath);
            if (string.IsNullOrWhiteSpace(suggested)) suggested = "файл";
            using var dlg = new System.Windows.Forms.SaveFileDialog
            {
                FileName = suggested,
                InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
                Filter = "Все файлы (*.*)|*.*|Текст (*.txt)|*.txt|Markdown (*.md)|*.md|Word (*.docx)|*.docx|PDF (*.pdf)|*.pdf"
            };
            if (dlg.ShowDialog(this) == DialogResult.OK)
            {
                Program.Log("download: " + dlg.FileName);
                e.ResultFilePath = dlg.FileName;
            }
            else
            {
                e.Cancel = true;
            }
        };

        core.NavigationCompleted += async (_, _) =>
        {
            // Первая отрисовка страницы: теперь можно показывать окно.
            if (Opacity < 1) BeginInvoke(() => { Opacity = 1; Program.Log("window shown"); });
            try
            {
                var viewport = await core.ExecuteScriptAsync(
                    "JSON.stringify({w:innerWidth,h:innerHeight,dpr:devicePixelRatio})");
                Program.Log("web viewport: " + viewport);
            }
            catch { }
        };

        core.Settings.AreDefaultContextMenusEnabled = true; // без этого событие правого клика не приходит
        core.Settings.IsZoomControlEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;

        // Правый клик: собственное меню страницы. Нативное меню не используется вовсе:
        // и его окно, и встроенная отрисовка ошибок в движке работают ненадёжно.
        // Проверка орфографии теперь своя — словарь Ханспелл на самой странице.
        core.ContextMenuRequested += (_, e) =>
        {
            e.MenuItems.Clear();
            e.Handled = true;
        };

        // Мост обёртка → страница: рабочая папка data\docs (window.TetrSite).
        // Объект назначается странице ПОСЛЕ её загрузки (NavigationCompleted):
        // при навигации окно пересоздаётся и раннее назначение теряется.
        core.AddHostObjectToScript("TetrSite", new TetrSiteHost());
        core.NavigationCompleted += async (_, _) =>
        {
            try
            {
                await core.ExecuteScriptAsync("window.TetrSite = window.chrome.webview.hostObjects.sync.TetrSite;");
                core.PostWebMessageAsJson("{\"cmd\":\"tetr\"}");
                Program.Log("tetr: assigned");
            }
            catch (Exception ex) { Program.Log("tetr assign: " + ex.Message); }
        };

        _web.Source = new Uri("https://tetrad.local/index.html");
        Program.Log("web: source set");
    }
}
