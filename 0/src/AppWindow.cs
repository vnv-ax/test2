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

    public AppWindow()
    {
        Program.Log("appwindow ctor");
        Text = "T";
        BackColor = InkColor;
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
            BackColor = InkColor,
            DefaultBackgroundColor = InkColor,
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
            options: new CoreWebView2EnvironmentOptions());
        await _web.EnsureCoreWebView2Async(env);
        _web.DefaultBackgroundColor = InkColor;

        var core = _web.CoreWebView2;

        core.SetVirtualHostNameToFolderMapping(
            "tetrad.local", Program.AppDir, CoreWebView2HostResourceAccessKind.Allow);

        core.NewWindowRequested += (_, e) => e.Handled = true;
        core.NavigationStarting += (_, e) =>
        {
            var uri = new Uri(e.Uri);
            if (uri.Host != "tetrad.local") e.Cancel = true;
        };

        core.DownloadStarting += (_, e) =>
        {
            var exports = Path.Combine(Program.DataDir, "exports");
            Directory.CreateDirectory(exports);
            var name = Path.GetFileName(new Uri(e.ResultFilePath).LocalPath);
            e.ResultFilePath = Path.Combine(exports, string.IsNullOrWhiteSpace(name) ? "файл" : name);
        };

        core.NavigationCompleted += async (_, _) =>
        {
            try
            {
                var viewport = await core.ExecuteScriptAsync(
                    "JSON.stringify({w:innerWidth,h:innerHeight,dpr:devicePixelRatio})");
                Program.Log("web viewport: " + viewport);
            }
            catch { }
        };

        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.IsZoomControlEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;

        _web.Source = new Uri("https://tetrad.local/index.html");
        Program.Log("web: source set");
    }
}
