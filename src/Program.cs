using Microsoft.Web.WebView2.Core;

namespace T;

internal static class Program
{
    public static string BaseDir = AppContext.BaseDirectory;
    public static string AppDir = Path.Combine(BaseDir, "app");
    public static string DataDir = Path.Combine(BaseDir, "data");

    [STAThread]
    private static void Main(string[] args)
    {
        Environment.SetEnvironmentVariable(
            "WEBVIEW2_DEFAULT_BACKGROUND_COLOR",
            "0xFF171410",
            EnvironmentVariableTarget.Process);

        ApplicationConfiguration.Initialize();
        Application.ThreadException += (_, e) => Log("thread: " + e.Exception.ToString());
        AppDomain.CurrentDomain.UnhandledException += (_, e) => Log("unhandled: " + e.ExceptionObject.ToString());

        Application.Run(new AppWindow());
        Log("app window closed");
    }

    public static void Log(string msg)
    {
        try
        {
            Directory.CreateDirectory(DataDir);
            File.AppendAllText(Path.Combine(DataDir, "log.txt"), DateTime.Now.ToString("HH:mm:ss.fff") + " " + msg + Environment.NewLine);
        }
        catch { }
    }
}
