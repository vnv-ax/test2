using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Tekst;

/// <summary>
/// Окно без рамки на весь экран с одним WebView2.
/// Данные никогда не уходят в сеть: всё, кроме виртуального хоста app.local, блокируется.
/// Нативные функции: сохранение файла наружу (txt/md/docx), печать в PDF, выход.
/// </summary>
public sealed class MainForm : Form
{
    private const string Host = "app.local";
    private static readonly Color Desk = Color.FromArgb(0x12, 0x11, 0x10);
    private readonly WebView2 _web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Desk };

    public MainForm()
    {
        FormBorderStyle = FormBorderStyle.None;
        WindowState = FormWindowState.Maximized;
        BackColor = Desk;
        Text = "Текст";
        Controls.Add(_web);
        Load += async (_, _) => await InitAsync();
    }

    private static string DataDir()
    {
        var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Tekst", "WebView2");
        Directory.CreateDirectory(dir);
        return dir;
    }

    /// <summary>Общая настройка для основного окна и невидимого «печатника».</summary>
    private static void Lock(CoreWebView2 core)
    {
        var s = core.Settings;
        s.AreDefaultContextMenusEnabled = false;
        s.AreDevToolsEnabled = false;
        s.AreBrowserAcceleratorKeysEnabled = false; // F10, Ctrl+P и прочее принадлежат приложению
        s.IsStatusBarEnabled = false;
        s.IsZoomControlEnabled = false;
        s.IsPinchZoomEnabled = false;
        s.IsSwipeNavigationEnabled = false;
        s.IsGeneralAutofillEnabled = false;
        s.IsPasswordAutosaveEnabled = false;
        s.IsBuiltInErrorPageEnabled = false;

        core.SetVirtualHostNameToFolderMapping(Host, Path.Combine(AppContext.BaseDirectory, "wwwroot"),
            CoreWebView2HostResourceAccessKind.Allow);

        // Сеть закрыта полностью.
        core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
        core.WebResourceRequested += (_, e) =>
        {
            var uri = new Uri(e.Request.Uri);
            if (uri.Host != Host && uri.Scheme is not ("data" or "blob" or "about"))
                e.Response = core.Environment.CreateWebResourceResponse(null, 403, "Blocked", "");
        };
        core.NewWindowRequested += (_, e) => e.Handled = true;
        core.NavigationStarting += (_, e) =>
        {
            if (!e.Uri.StartsWith($"https://{Host}/", StringComparison.Ordinal)) e.Cancel = true;
        };
        core.PermissionRequested += (_, e) =>
            e.State = e.PermissionKind is CoreWebView2PermissionKind.ClipboardRead
                ? CoreWebView2PermissionState.Allow
                : CoreWebView2PermissionState.Deny;
    }

    private async Task InitAsync()
    {
        var env = await CoreWebView2Environment.CreateAsync(null, DataDir(),
            new CoreWebView2EnvironmentOptions("--disable-spell-checking"));
        await _web.EnsureCoreWebView2Async(env);
        Lock(_web.CoreWebView2);
        _web.CoreWebView2.WebMessageReceived += OnMessage;
        _web.CoreWebView2.Navigate($"https://{Host}/index.html");
    }

    private async void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            using var doc = JsonDocument.Parse(e.WebMessageAsJson);
            var r = doc.RootElement;
            switch (r.GetProperty("type").GetString())
            {
                case "save":
                    SaveBytes(r.GetProperty("name").GetString()!, Convert.FromBase64String(r.GetProperty("data").GetString()!));
                    break;
                case "pdf":
                    await SavePdf(r.GetProperty("name").GetString()!, r.GetProperty("html").GetString()!);
                    break;
                case "exit":
                    Close();
                    break;
            }
        }
        catch (Exception ex)
        {
            Post(new { type = "error", message = ex.Message });
        }
    }

    private void SaveBytes(string name, byte[] data)
    {
        var ext = Path.GetExtension(name);
        using var dlg = new SaveFileDialog
        {
            FileName = name,
            Filter = $"*{ext}|*{ext}|Все файлы|*.*",
            OverwritePrompt = true,
        };
        if (dlg.ShowDialog(this) != DialogResult.OK) { Post(new { type = "saved", ok = false }); return; }
        File.WriteAllBytes(dlg.FileName, data);
        Post(new { type = "saved", ok = true });
    }

    /// <summary>
    /// PDF печатается из отдельной невидимой страницы print.html, которая берёт те же локальные шрифты.
    /// Интерфейс в PDF не попадает.
    /// </summary>
    private async Task SavePdf(string name, string html)
    {
        using var dlg = new SaveFileDialog { FileName = name, Filter = "PDF|*.pdf", OverwritePrompt = true };
        if (dlg.ShowDialog(this) != DialogResult.OK) { Post(new { type = "saved", ok = false }); return; }

        using var printer = new WebView2 { Width = 800, Height = 600, Visible = false };
        Controls.Add(printer);
        try
        {
            var env = _web.CoreWebView2.Environment;
            await printer.EnsureCoreWebView2Async(env);
            var core = printer.CoreWebView2;
            Lock(core);

            var ready = new TaskCompletionSource();
            core.WebMessageReceived += (_, m) => { if (m.TryGetWebMessageAsString() == "ready") ready.TrySetResult(); };
            var loaded = new TaskCompletionSource();
            core.NavigationCompleted += (_, _) => loaded.TrySetResult();
            core.Navigate($"https://{Host}/print.html");
            await loaded.Task;
            core.PostWebMessageAsString(html);
            await ready.Task.WaitAsync(TimeSpan.FromSeconds(20));

            var ps = env.CreatePrintSettings();
            ps.PageWidth = 8.27; ps.PageHeight = 11.69; // A4, дюймы
            ps.MarginTop = ps.MarginBottom = 0.9;
            ps.MarginLeft = ps.MarginRight = 0.9;
            ps.ShouldPrintBackgrounds = false;
            ps.ShouldPrintHeaderAndFooter = false;
            var ok = await core.PrintToPdfAsync(dlg.FileName, ps);
            Post(new { type = "saved", ok });
        }
        finally
        {
            Controls.Remove(printer);
        }
    }

    private void Post(object msg) => _web.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(msg));
}
