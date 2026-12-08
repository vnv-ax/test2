using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace T;

internal static class Program
{
	public static string BaseDir = AppContext.BaseDirectory;

	public static string AppDir = Path.Combine(BaseDir, "app");

	// Всё пользовательское — в одной папке, её одну и переносят:
	// userdata_keep\data (настройки, листы, закладки, журнал)
	// userdata_keep\runtime-data (профиль WebView2)
	public static string UserDir = Path.Combine(BaseDir, "userdata_keep");

	public static string DataDir = "";

	public static string WebDataDir = "";

	// Один экземпляр — на каждую копию приложения отдельно.
	// Мьютекс привязан к папке, из которой запущен exe: две разные копии
	// живут одновременно, а повторный запуск той же копии не лезет в её
	// профиль WebView2 второй раз.
	[DllImport("user32.dll")]
	private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

	[DllImport("user32.dll")]
	private static extern bool SetForegroundWindow(IntPtr hWnd);

	[DllImport("user32.dll")]
	private static extern bool IsIconic(IntPtr hWnd);

	private static string MutexName()
	{
		string folder = Path.GetFullPath(BaseDir).TrimEnd(Path.DirectorySeparatorChar).ToLowerInvariant();
		byte[] hash = System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(folder));
		return @"Local\T-notebook-" + Convert.ToHexString(hash, 0, 8);
	}

	[STAThread]
	private static void Main(string[] args)
	{
		using Mutex mutex = new Mutex(true, MutexName(), out bool isFirst);
		if (!isFirst)
		{
			ActivateRunningWindow();
			return;
		}
		InitUserDirs();
		Environment.SetEnvironmentVariable("WEBVIEW2_DEFAULT_BACKGROUND_COLOR", "0xFF171410", EnvironmentVariableTarget.Process);
		ApplicationConfiguration.Initialize();
		Application.ThreadException += delegate(object _, ThreadExceptionEventArgs e)
		{
			Log("thread: " + e.Exception.ToString());
		};
		AppDomain.CurrentDomain.UnhandledException += delegate(object _, UnhandledExceptionEventArgs e)
		{
			Log("unhandled: " + e.ExceptionObject.ToString());
		};
		Application.Run(new AppWindow());
		Log("app window closed");
		GC.KeepAlive(mutex);
	}

	// Повторный запуск этой же копии не открывает второе окно —
	// поднимает уже открытое. Размер окна не трогаем: приложение всегда
	// развёрнуто, кнопки восстановления у него нет.
	private static void ActivateRunningWindow()
	{
		try
		{
			string self = Path.GetFullPath(Environment.ProcessPath ?? "");
			foreach (Process process in Process.GetProcessesByName("T"))
			{
				if (process.Id == Environment.ProcessId) continue;
				string exe = "";
				try { exe = Path.GetFullPath(process.MainModule?.FileName ?? ""); } catch { }
				if (!string.Equals(exe, self, StringComparison.OrdinalIgnoreCase)) continue;
				IntPtr handle = process.MainWindowHandle;
				if (handle == IntPtr.Zero) continue;
				if (IsIconic(handle)) ShowWindow(handle, 9);
				SetForegroundWindow(handle);
				return;
			}
		}
		catch
		{
		}
	}

	public static void Log(string msg)
	{
		try
		{
			if (DataDir.Length == 0) return;
			Directory.CreateDirectory(DataDir);
			File.AppendAllText(Path.Combine(DataDir, "log.txt"), DateTime.Now.ToString("HH:mm:ss.fff") + " " + msg + Environment.NewLine);
		}
		catch
		{
		}
	}

	// Все пользовательские данные — только в userdata_keep: папка создаётся
	// при первом запуске, ничего ниоткуда не переносится.
	private static void InitUserDirs()
	{
		DataDir = Path.Combine(UserDir, "data");
		WebDataDir = Path.Combine(UserDir, "runtime-data");
		try
		{
			Directory.CreateDirectory(DataDir);
			Directory.CreateDirectory(WebDataDir);
		}
		catch
		{
		}
		Log("userdir: data=" + DataDir);
		Log("userdir: web=" + WebDataDir);
	}
}
