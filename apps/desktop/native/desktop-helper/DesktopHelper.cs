// MyPet desktop helper (Windows only).
//
// A small, separate process that does the few things Electron can't: put a window into the
// desktop layer behind the icons (live wallpaper), keep a window just above the desktop and
// below every other window (Desktop Only mode), tell whether a full-screen app is in front, and
// read the Windows wallpaper setting so it can be restored. It changes nothing on its own: every
// action comes from the MyPet app over stdin, one command per line, and each answer is one JSON
// line on stdout. Events (e.g. Explorer restarted) are JSON lines with an "event" field.
//
// It uses only documented Win32 calls, except the 0x052C message to Progman, which the desktop
// has answered since Windows 8 by creating the WorkerW layer that wallpaper apps draw into. If
// that layer can't be found, the command fails and the app falls back to normal pet windows.
//
// Built with the C# compiler that ships with the .NET Framework 4.x in every Windows 10 and 11
// (see scripts/build-helper.mjs), so it needs nothing installed. C# 5 syntax only.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class Native
{
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    public delegate void WinEventProc(IntPtr hook, uint evt, IntPtr hwnd, int idObject, int idChild, uint thread, uint time);

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X, Y; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, string name);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string name);
    [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr h, uint msg, IntPtr w, IntPtr l, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr l);
    [DllImport("user32.dll")] public static extern IntPtr SetParent(IntPtr child, IntPtr parent);
    [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern int MapWindowPoints(IntPtr from, IntPtr to, ref POINT pt, uint count);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder sb, int max);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool GetMonitorInfo(IntPtr mon, ref MONITORINFO info);
    [DllImport("user32.dll")] public static extern IntPtr GetShellWindow();
    [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int index);
    [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr h, int index, int value);
    [DllImport("user32.dll")] public static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr mod, WinEventProc proc, uint pid, uint tid, uint flags);
    [DllImport("user32.dll")] public static extern bool UnhookWinEvent(IntPtr hook);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern uint RegisterWindowMessage(string name);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool SystemParametersInfo(uint action, uint param, StringBuilder value, uint winIni);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool SystemParametersInfo(uint action, uint param, string value, uint winIni);

    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT pt);
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT pt);
    [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();

    public static readonly IntPtr HWND_TOP = IntPtr.Zero;
    public static readonly IntPtr HWND_BOTTOM = new IntPtr(1);
    public const uint SWP_NOSIZE = 0x0001, SWP_NOMOVE = 0x0002, SWP_NOACTIVATE = 0x0010, SWP_NOOWNERZORDER = 0x0200, SWP_SHOWWINDOW = 0x0040;
    public const uint GW_HWNDPREV = 3, GA_ROOT = 2;
    public const int GWL_STYLE = -16;
    public const int WS_CHILD = 0x40000000, WS_POPUP = unchecked((int)0x80000000);
    public const uint EVENT_SYSTEM_FOREGROUND = 0x0003, WINEVENT_OUTOFCONTEXT = 0x0000;
    public const uint MONITOR_DEFAULTTONEAREST = 2;
    public const uint SPI_GETDESKWALLPAPER = 0x0073, SPI_SETDESKWALLPAPER = 0x0014, SPIF_UPDATEINIFILE = 1, SPIF_SENDCHANGE = 2;

    public static string ClassOf(IntPtr h)
    {
        if (h == IntPtr.Zero) return "";
        StringBuilder sb = new StringBuilder(256);
        GetClassName(h, sb, sb.Capacity);
        return sb.ToString();
    }
}

internal sealed class DesktopLayer
{
    public IntPtr Progman;
    public IntPtr DefView;
    public IntPtr WorkerW;
    /// "legacy": WorkerW is a top-level window behind the icons (Windows 10, Windows 11 before 24H2).
    /// "progman-child": WorkerW and the icons are children of Progman (Windows 11 24H2 and later).
    public string Layout = "none";

    public static DesktopLayer Find(bool create)
    {
        DesktopLayer d = new DesktopLayer();
        d.Progman = Native.FindWindow("Progman", null);
        if (d.Progman == IntPtr.Zero) return d;
        if (create)
        {
            IntPtr res;
            // Ask the desktop to create its wallpaper layer (WorkerW) if it hasn't already.
            Native.SendMessageTimeout(d.Progman, 0x052C, new IntPtr(0xD), new IntPtr(0x1), 0, 1000, out res);
            Native.SendMessageTimeout(d.Progman, 0x052C, IntPtr.Zero, IntPtr.Zero, 0, 1000, out res);
        }
        IntPtr childDefView = Native.FindWindowEx(d.Progman, IntPtr.Zero, "SHELLDLL_DefView", null);
        IntPtr childWorker = Native.FindWindowEx(d.Progman, IntPtr.Zero, "WorkerW", null);
        if (childDefView != IntPtr.Zero && childWorker != IntPtr.Zero)
        {
            d.DefView = childDefView;
            d.WorkerW = childWorker;
            d.Layout = "progman-child";
            return d;
        }
        IntPtr iconsHost = IntPtr.Zero;
        IntPtr defView = IntPtr.Zero;
        Native.EnumWindows(delegate(IntPtr h, IntPtr l)
        {
            IntPtr dv = Native.FindWindowEx(h, IntPtr.Zero, "SHELLDLL_DefView", null);
            if (dv != IntPtr.Zero) { iconsHost = h; defView = dv; return false; }
            return true;
        }, IntPtr.Zero);
        d.DefView = defView;
        if (iconsHost != IntPtr.Zero)
        {
            IntPtr behind = Native.FindWindowEx(IntPtr.Zero, iconsHost, "WorkerW", null);
            if (behind != IntPtr.Zero) { d.WorkerW = behind; d.Layout = "legacy"; }
        }
        return d;
    }
}

internal sealed class Helper : Form
{
    private readonly object writeLock = new object();
    // This is a GUI-subsystem program with no console, so the standard streams are opened directly
    // (setting Console.OutputEncoding would try to change a console that doesn't exist, and throw).
    private static readonly StreamWriter output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
    private static readonly StreamReader input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
    private readonly HashSet<IntPtr> desktopOnly = new HashSet<IntPtr>();
    private readonly HashSet<IntPtr> wallpapers = new HashSet<IntPtr>();
    private readonly uint taskbarCreated = Native.RegisterWindowMessage("TaskbarCreated");
    private Native.WinEventProc foregroundProc;
    private IntPtr foregroundHook = IntPtr.Zero;
    private readonly uint ownPid = (uint)Process.GetCurrentProcess().Id;
    private readonly uint parentPid;
    private System.Windows.Forms.Timer pointerTimer;
    private bool pointerOnDesktop;
    private int lastX = int.MinValue, lastY = int.MinValue;
    private bool lastDown;

    public Helper(uint parentPid)
    {
        this.parentPid = parentPid;
        ShowInTaskbar = false;
        FormBorderStyle = FormBorderStyle.None;
        Opacity = 0;
        Width = 1;
        Height = 1;
        StartPosition = FormStartPosition.Manual;
        Left = -32000;
        Top = -32000;
    }

    protected override void SetVisibleCore(bool value)
    {
        // A real (top-level) window that is never shown: it receives broadcast messages such as
        // TaskbarCreated, which a message-only window would not.
        if (!IsHandleCreated) CreateHandle();
        base.SetVisibleCore(false);
    }

    protected override void WndProc(ref Message m)
    {
        if (taskbarCreated != 0 && m.Msg == (int)taskbarCreated)
        {
            wallpapers.Clear();
            Emit("{\"event\":\"explorer-restarted\"}");
        }
        base.WndProc(ref m);
    }

    public void Start()
    {
        foregroundProc = OnForeground;
        // Create the window handle now, so commands can be passed to this thread straight away.
        IntPtr unused = Handle;
        Thread reader = new Thread(ReadLoop);
        reader.IsBackground = true;
        reader.Start();
    }

    private void ReadLoop()
    {
        string line;
        while ((line = input.ReadLine()) != null)
        {
            string captured = line;
            try { BeginInvoke(new Action(delegate { HandleCommand(captured); })); }
            catch (Exception) { break; }
        }
        // The app closed our stdin (it quit or crashed): leave windows as they are and exit.
        try { BeginInvoke(new Action(delegate { Shutdown(); })); } catch (Exception) { Environment.Exit(0); }
    }

    private void Shutdown()
    {
        if (foregroundHook != IntPtr.Zero) Native.UnhookWinEvent(foregroundHook);
        Application.Exit();
    }

    private void Emit(string json)
    {
        lock (writeLock)
        {
            output.Write(json);
            output.Write("\n");
            output.Flush();
        }
    }

    private static string Str(string s)
    {
        if (s == null) return "null";
        StringBuilder sb = new StringBuilder("\"");
        foreach (char c in s)
        {
            if (c == '"' || c == '\\') sb.Append('\\').Append(c);
            else if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4"));
            else sb.Append(c);
        }
        return sb.Append('"').ToString();
    }

    private static IntPtr Hwnd(string s)
    {
        return new IntPtr(long.Parse(s, CultureInfo.InvariantCulture));
    }

    private static int Int(string s)
    {
        return int.Parse(s, CultureInfo.InvariantCulture);
    }

    /// Only windows of the app that started this helper may be moved.
    private bool Ours(IntPtr h)
    {
        if (!Native.IsWindow(h)) return false;
        uint pid;
        Native.GetWindowThreadProcessId(h, out pid);
        return pid != 0 && (pid == parentPid || parentPid == 0);
    }

    private void HandleCommand(string line)
    {
        string[] p = line.Trim().Split(' ');
        string id = p.Length > 0 ? p[0] : "0";
        try
        {
            string body = Run(p);
            Emit("{\"id\":" + Str(id) + ",\"ok\":true" + (body.Length > 0 ? "," + body : "") + "}");
        }
        catch (Exception e)
        {
            Emit("{\"id\":" + Str(id) + ",\"ok\":false,\"error\":" + Str(e.Message) + "}");
        }
    }

    private string Run(string[] p)
    {
        if (p.Length < 2) throw new Exception("No command");
        string cmd = p[1];
        switch (cmd)
        {
            case "hello":
                return "\"version\":1,\"os\":" + Str(Environment.OSVersion.Version.ToString());
            case "probe":
            {
                DesktopLayer d = DesktopLayer.Find(p.Length > 2 && p[2] == "create");
                return "\"layout\":" + Str(d.Layout) + ",\"progman\":" + B(d.Progman != IntPtr.Zero) + ",\"icons\":" + B(d.DefView != IntPtr.Zero) + ",\"workerw\":" + B(d.WorkerW != IntPtr.Zero);
            }
            case "wallpaper-attach":
                return AttachWallpaper(Need(p, 7));
            case "wallpaper-move":
            {
                Need(p, 7);
                IntPtr h = Hwnd(p[2]);
                if (!Ours(h)) throw new Exception("Not an app window");
                MoveChild(h, Int(p[3]), Int(p[4]), Int(p[5]), Int(p[6]));
                return "";
            }
            case "wallpaper-detach":
            {
                Need(p, 3);
                IntPtr h = Hwnd(p[2]);
                wallpapers.Remove(h);
                if (Ours(h)) Native.SetParent(h, IntPtr.Zero);
                return "";
            }
            case "parent-of":
            {
                Need(p, 3);
                IntPtr h = Hwnd(p[2]);
                IntPtr parent = Native.GetParent(h);
                return "\"parent\":" + Str(Native.ClassOf(parent)) + ",\"root\":" + Str(Native.ClassOf(Native.GetAncestor(h, Native.GA_ROOT)));
            }
            case "desktop-only-add":
            {
                Need(p, 3);
                IntPtr h = Hwnd(p[2]);
                if (!Ours(h)) throw new Exception("Not an app window");
                desktopOnly.Add(h);
                EnsureHook();
                return "\"placed\":" + B(SendToDesktop(h));
            }
            case "desktop-only-remove":
            {
                Need(p, 3);
                desktopOnly.Remove(Hwnd(p[2]));
                return "";
            }
            case "is-behind":
            {
                // Test support: is a normal (not always-on-top) window of another app above this one,
                // and is this one still above the desktop?
                Need(p, 3);
                IntPtr h = Hwnd(p[2]);
                return "\"behind\":" + B(IsBehindOthers(h)) + ",\"aboveDesktop\":" + B(IsAboveDesktop(h)) + ",\"topmost\":" + B(IsTopmost(h));
            }
            case "pointer-watch":
            {
                // Interactive wallpaper: report the mouse while it is over the bare desktop only.
                Need(p, 3);
                SetPointerWatch(p[2] == "on");
                return "";
            }
            case "fullscreen":
                return "\"fullscreen\":" + B(ForegroundIsFullscreen());
            case "get-wallpaper":
            {
                StringBuilder sb = new StringBuilder(1024);
                Native.SystemParametersInfo(Native.SPI_GETDESKWALLPAPER, (uint)sb.Capacity, sb, 0);
                string style = "", tile = "";
                using (RegistryKey k = Registry.CurrentUser.OpenSubKey("Control Panel\\Desktop"))
                {
                    if (k != null)
                    {
                        style = Convert.ToString(k.GetValue("WallpaperStyle", ""), CultureInfo.InvariantCulture);
                        tile = Convert.ToString(k.GetValue("TileWallpaper", ""), CultureInfo.InvariantCulture);
                    }
                }
                return "\"path\":" + Str(sb.ToString()) + ",\"style\":" + Str(style) + ",\"tile\":" + Str(tile);
            }
            case "refresh-wallpaper":
            {
                // After a live wallpaper is closed: redraw the current Windows wallpaper, changing nothing.
                StringBuilder sb = new StringBuilder(1024);
                Native.SystemParametersInfo(Native.SPI_GETDESKWALLPAPER, (uint)sb.Capacity, sb, 0);
                return "\"applied\":" + B(Native.SystemParametersInfo(Native.SPI_SETDESKWALLPAPER, 0, sb.ToString(), 0));
            }
            case "set-wallpaper":
            {
                // Only used to restore the settings saved before a live wallpaper was turned on.
                Need(p, 5);
                string path = p[2] == "-" ? "" : Encoding.UTF8.GetString(Convert.FromBase64String(p[2]));
                using (RegistryKey k = Registry.CurrentUser.OpenSubKey("Control Panel\\Desktop", true))
                {
                    if (k != null)
                    {
                        if (p[3] != "-") k.SetValue("WallpaperStyle", p[3]);
                        if (p[4] != "-") k.SetValue("TileWallpaper", p[4]);
                    }
                }
                bool ok = Native.SystemParametersInfo(Native.SPI_SETDESKWALLPAPER, 0, path, Native.SPIF_UPDATEINIFILE | Native.SPIF_SENDCHANGE);
                return "\"applied\":" + B(ok);
            }
            default:
                throw new Exception("Unknown command " + cmd);
        }
    }

    private static string B(bool b) { return b ? "true" : "false"; }

    private static string[] Need(string[] p, int n)
    {
        if (p.Length < n) throw new Exception("Missing arguments");
        return p;
    }

    // ---- live wallpaper -----------------------------------------------------------------------

    private string AttachWallpaper(string[] p)
    {
        IntPtr h = Hwnd(p[2]);
        if (!Ours(h)) throw new Exception("Not an app window");
        DesktopLayer d = DesktopLayer.Find(true);
        if (d.Layout == "none") throw new Exception("The desktop wallpaper layer was not found on this version of Windows.");
        int style = Native.GetWindowLong(h, Native.GWL_STYLE);
        Native.SetWindowLong(h, Native.GWL_STYLE, (style | Native.WS_CHILD) & ~Native.WS_POPUP);
        if (d.Layout == "legacy")
        {
            Native.SetParent(h, d.WorkerW);
        }
        else
        {
            // Windows 11 24H2: Progman holds the icons (SHELLDLL_DefView) above its WorkerW.
            // Our window goes between them: under the icons, over the plain wallpaper.
            Native.SetParent(h, d.Progman);
            Native.SetWindowPos(h, d.DefView, 0, 0, 0, 0, Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE);
        }
        MoveChild(h, Int(p[3]), Int(p[4]), Int(p[5]), Int(p[6]));
        wallpapers.Add(h);
        return "\"layout\":" + Str(d.Layout) + ",\"parent\":" + Str(Native.ClassOf(Native.GetParent(h)));
    }

    /// Place a child window at screen coordinates (physical pixels).
    private static void MoveChild(IntPtr h, int x, int y, int w, int hgt)
    {
        IntPtr parent = Native.GetParent(h);
        Native.POINT pt = new Native.POINT();
        pt.X = x;
        pt.Y = y;
        if (parent != IntPtr.Zero) Native.MapWindowPoints(IntPtr.Zero, parent, ref pt, 1);
        Native.SetWindowPos(h, IntPtr.Zero, pt.X, pt.Y, w, hgt, Native.SWP_NOACTIVATE | Native.SWP_NOOWNERZORDER | 0x0004 /* NOZORDER */ | Native.SWP_SHOWWINDOW);
    }

    // ---- desktop only --------------------------------------------------------------------------

    private void EnsureHook()
    {
        if (foregroundHook != IntPtr.Zero) return;
        foregroundHook = Native.SetWinEventHook(Native.EVENT_SYSTEM_FOREGROUND, Native.EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, foregroundProc, 0, 0, Native.WINEVENT_OUTOFCONTEXT);
    }

    private void OnForeground(IntPtr hook, uint evt, IntPtr hwnd, int idObject, int idChild, uint thread, uint time)
    {
        // Whenever any window comes to the front (including a pet that was just clicked), put the
        // desktop-only pets back just above the desktop.
        List<IntPtr> gone = new List<IntPtr>();
        foreach (IntPtr h in desktopOnly)
        {
            if (!Native.IsWindow(h)) gone.Add(h);
            else SendToDesktop(h);
        }
        foreach (IntPtr h in gone) desktopOnly.Remove(h);
    }

    /// The desktop window that everything else is stacked above.
    private static IntPtr DesktopWindow()
    {
        DesktopLayer d = DesktopLayer.Find(false);
        if (d.Layout == "legacy" && d.WorkerW != IntPtr.Zero)
        {
            // Legacy: the icons' host and its WorkerW are both at the bottom; stay above the icons' host.
            IntPtr host = Native.GetParent(d.DefView);
            return host != IntPtr.Zero ? host : d.Progman;
        }
        return d.Progman != IntPtr.Zero ? d.Progman : Native.GetShellWindow();
    }

    private static bool SendToDesktop(IntPtr h)
    {
        IntPtr desk = DesktopWindow();
        if (desk == IntPtr.Zero) return false;
        // Insert our window directly above the desktop: behind the window that is above the desktop.
        IntPtr above = Native.GetWindow(desk, Native.GW_HWNDPREV);
        while (above == h && above != IntPtr.Zero) above = Native.GetWindow(above, Native.GW_HWNDPREV);
        IntPtr after = above != IntPtr.Zero ? above : Native.HWND_TOP;
        return Native.SetWindowPos(h, after, 0, 0, 0, 0, Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE | Native.SWP_NOOWNERZORDER);
    }

    private bool IsBehindOthers(IntPtr h)
    {
        // Walk up the z-order from our window: any visible window of another process above us?
        // Then we are behind it. True when at least one other-process visible window is above.
        IntPtr cur = Native.GetWindow(h, Native.GW_HWNDPREV);
        while (cur != IntPtr.Zero)
        {
            uint pid;
            Native.GetWindowThreadProcessId(cur, out pid);
            if (pid != parentPid && pid != ownPid && Native.IsWindowVisible(cur) && !IsTopmost(cur)) return true;
            cur = Native.GetWindow(cur, Native.GW_HWNDPREV);
        }
        return false;
    }

    private static bool IsTopmost(IntPtr h)
    {
        return (Native.GetWindowLong(h, -20 /* GWL_EXSTYLE */) & 0x8 /* WS_EX_TOPMOST */) != 0;
    }

    private static bool IsAboveDesktop(IntPtr h)
    {
        IntPtr desk = DesktopWindow();
        IntPtr cur = Native.GetWindow(h, 2 /* GW_HWNDNEXT */);
        while (cur != IntPtr.Zero)
        {
            if (cur == desk) return true;
            cur = Native.GetWindow(cur, 2);
        }
        return false;
    }

    // ---- the mouse over the desktop (interactive wallpaper) ------------------------------------

    private void SetPointerWatch(bool on)
    {
        if (on && pointerTimer == null)
        {
            pointerTimer = new System.Windows.Forms.Timer();
            pointerTimer.Interval = 33;
            pointerTimer.Tick += delegate { PollPointer(); };
            pointerTimer.Start();
        }
        else if (!on && pointerTimer != null)
        {
            pointerTimer.Stop();
            pointerTimer.Dispose();
            pointerTimer = null;
            if (pointerOnDesktop) Emit("{\"event\":\"pointer\",\"desktop\":false}");
            pointerOnDesktop = false;
        }
    }

    /// Only the position and the main button are read, and only reported while the mouse is over
    /// the desktop itself (not over any app). Keys are never read.
    private void PollPointer()
    {
        Native.POINT pt;
        if (!Native.GetCursorPos(out pt)) return;
        bool desktop = IsDesktopAt(pt);
        if (!desktop)
        {
            if (pointerOnDesktop) Emit("{\"event\":\"pointer\",\"desktop\":false}");
            pointerOnDesktop = false;
            return;
        }
        int button = Native.GetSystemMetrics(23 /* SM_SWAPBUTTON */) != 0 ? 0x02 : 0x01;
        bool down = (Native.GetAsyncKeyState(button) & 0x8000) != 0;
        if (pointerOnDesktop && pt.X == lastX && pt.Y == lastY && down == lastDown) return;
        pointerOnDesktop = true;
        lastX = pt.X;
        lastY = pt.Y;
        lastDown = down;
        Emit("{\"event\":\"pointer\",\"desktop\":true,\"x\":" + pt.X.ToString(CultureInfo.InvariantCulture) + ",\"y\":" + pt.Y.ToString(CultureInfo.InvariantCulture) + ",\"down\":" + B(down) + "}");
    }

    private bool IsDesktopAt(Native.POINT pt)
    {
        IntPtr h = Native.WindowFromPoint(pt);
        if (h == IntPtr.Zero) return false;
        if (wallpapers.Contains(h)) return true;
        string cls = Native.ClassOf(h);
        if (cls != "SysListView32" && cls != "SHELLDLL_DefView" && cls != "WorkerW" && cls != "Progman") return false;
        string root = Native.ClassOf(Native.GetAncestor(h, Native.GA_ROOT));
        return root == "Progman" || root == "WorkerW";
    }

    // ---- full screen ---------------------------------------------------------------------------

    private bool ForegroundIsFullscreen()
    {
        IntPtr fg = Native.GetForegroundWindow();
        if (fg == IntPtr.Zero) return false;
        string cls = Native.ClassOf(fg);
        if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd") return false;
        uint pid;
        Native.GetWindowThreadProcessId(fg, out pid);
        if (pid == parentPid || pid == ownPid) return false;
        Native.RECT r;
        if (!Native.GetWindowRect(fg, out r)) return false;
        Native.MONITORINFO mi = new Native.MONITORINFO();
        mi.cbSize = Marshal.SizeOf(typeof(Native.MONITORINFO));
        if (!Native.GetMonitorInfo(Native.MonitorFromWindow(fg, Native.MONITOR_DEFAULTTONEAREST), ref mi)) return false;
        return r.Left <= mi.rcMonitor.Left && r.Top <= mi.rcMonitor.Top && r.Right >= mi.rcMonitor.Right && r.Bottom >= mi.rcMonitor.Bottom;
    }

    private static void Fail(Exception e)
    {
        try
        {
            StreamWriter err = new StreamWriter(Console.OpenStandardError(), new UTF8Encoding(false));
            err.WriteLine("helper error: " + (e == null ? "unknown" : e.GetType().Name + ": " + e.Message));
            err.Flush();
        }
        catch (Exception) { }
        Environment.Exit(2);
    }

    [STAThread]
    private static int Main(string[] args)
    {
        uint parent = 0;
        if (args.Length > 0) uint.TryParse(args[0], NumberStyles.Integer, CultureInfo.InvariantCulture, out parent);
        // Work in physical pixels on every monitor, like the app's own coordinates converted for it.
        try { Native.SetProcessDpiAwarenessContext(new IntPtr(-4) /* PER_MONITOR_AWARE_V2 */); }
        catch (EntryPointNotFoundException) { Native.SetProcessDPIAware(); }
        // Anything unexpected is written to stderr (the app logs it) instead of a crash dialog.
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += delegate(object s, ThreadExceptionEventArgs e) { Fail(e.Exception); };
        AppDomain.CurrentDomain.UnhandledException += delegate(object s, UnhandledExceptionEventArgs e) { Fail(e.ExceptionObject as Exception); };
        Helper h = new Helper(parent);
        h.Start();
        h.Emit("{\"event\":\"ready\"}");
        Application.Run(h);
        return 0;
    }
}
