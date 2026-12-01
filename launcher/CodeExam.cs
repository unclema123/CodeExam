using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Threading;
using System.Windows.Forms;

public class CodeExamLauncher : Form
{
    private const int Port = 4380;
    private readonly string appDir;
    private Process serverProcess;
    private Label statusLabel;
    private Label urlLabel;
    private Button studentButton;
    private Button proctorButton;

    public CodeExamLauncher()
    {
        appDir = AppDomain.CurrentDomain.BaseDirectory;
        Text = "CodeExam · 程序机试";
        ClientSize = new Size(560, 310);
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        BackColor = Color.FromArgb(9, 15, 22);
        ForeColor = Color.FromArgb(219, 231, 244);
        Font = new Font("Microsoft YaHei UI", 9.5f);

        Label title = new Label();
        title.Text = "CodeExam";
        title.Font = new Font("Microsoft YaHei UI", 24f, FontStyle.Bold);
        title.ForeColor = Color.FromArgb(242, 248, 255);
        title.AutoSize = true;
        title.Location = new Point(32, 28);
        Controls.Add(title);

        Label subtitle = new Label();
        subtitle.Text = "程序机试 · 学生端 / 监考端 · 无 AI / Agent";
        subtitle.ForeColor = Color.FromArgb(126, 148, 170);
        subtitle.AutoSize = true;
        subtitle.Location = new Point(35, 82);
        Controls.Add(subtitle);

        Label divider = new Label();
        divider.BorderStyle = BorderStyle.Fixed3D;
        divider.Location = new Point(34, 112);
        divider.Size = new Size(490, 2);
        Controls.Add(divider);

        statusLabel = new Label();
        statusLabel.Text = "正在启动本地服务…";
        statusLabel.ForeColor = Color.FromArgb(255, 200, 87);
        statusLabel.AutoSize = true;
        statusLabel.Location = new Point(35, 130);
        Controls.Add(statusLabel);

        urlLabel = new Label();
        urlLabel.Text = "http://127.0.0.1:" + Port;
        urlLabel.ForeColor = Color.FromArgb(101, 182, 255);
        urlLabel.Font = new Font("Consolas", 10f);
        urlLabel.AutoSize = true;
        urlLabel.Location = new Point(35, 156);
        Controls.Add(urlLabel);

        studentButton = MakeButton("打开学生端", 35, 205, 150);
        studentButton.Click += delegate { OpenUrl("/#/student"); };
        Controls.Add(studentButton);

        proctorButton = MakeButton("打开监考台", 200, 205, 150);
        proctorButton.Click += delegate { OpenUrl("/#/proctor"); };
        Controls.Add(proctorButton);

        Button stopButton = MakeButton("停止服务并退出", 365, 205, 160);
        stopButton.Click += delegate { Close(); };
        Controls.Add(stopButton);

        Label foot = new Label();
        foot.Text = "默认考试码 EXAM2026 · 默认监考口令 proctor2026 · 正式使用前请修改 .env";
        foot.ForeColor = Color.FromArgb(95, 115, 136);
        foot.AutoSize = true;
        foot.Location = new Point(35, 265);
        Controls.Add(foot);

        FormClosing += OnFormClosing;
        Shown += delegate { StartServer(); };
    }

    private Button MakeButton(string text, int x, int y, int width)
    {
        Button button = new Button();
        button.Text = text;
        button.Location = new Point(x, y);
        button.Size = new Size(width, 38);
        button.FlatStyle = FlatStyle.Flat;
        button.FlatAppearance.BorderColor = Color.FromArgb(40, 62, 82);
        button.BackColor = Color.FromArgb(18, 29, 41);
        button.ForeColor = Color.FromArgb(219, 231, 244);
        button.Cursor = Cursors.Hand;
        return button;
    }

    private void StartServer()
    {
        string nodePath = Path.Combine(appDir, "node.exe");
        string scriptPath = Path.Combine(appDir, "server", "src", "index.js");
        if (!File.Exists(nodePath))
        {
            SetStatus("缺少 node.exe，请使用 CodeExam.bat 或安装 Node.js", true);
            return;
        }
        if (!File.Exists(scriptPath))
        {
            SetStatus("缺少 server/src/index.js，请重新解压便携包", true);
            return;
        }

        try
        {
            ProcessStartInfo info = new ProcessStartInfo(nodePath, "\"" + scriptPath + "\"");
            info.WorkingDirectory = appDir;
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.WindowStyle = ProcessWindowStyle.Hidden;
            info.EnvironmentVariables["PORT"] = Port.ToString();
            info.EnvironmentVariables["DB_PATH"] = Path.Combine(appDir, "server", "data", "db.json");
            serverProcess = Process.Start(info);
            ThreadPool.QueueUserWorkItem(delegate { WaitForServer(0); });
        }
        catch (Exception error)
        {
            SetStatus("启动失败：" + error.Message, true);
        }
    }

    private void WaitForServer(int attempt)
    {
        if (attempt > 60)
        {
            SetStatus("服务启动超时，请检查 4380 端口是否被占用", true);
            return;
        }
        if (IsHealthy())
        {
            SetStatus("服务已就绪，可以进入考场", false);
            return;
        }
        Thread.Sleep(500);
        WaitForServer(attempt + 1);
    }

    private bool IsHealthy()
    {
        try
        {
            using (WebClient client = new WebClient())
            {
                client.Encoding = System.Text.Encoding.UTF8;
                string body = client.DownloadString("http://127.0.0.1:" + Port + "/api/health");
                return body.Contains("\"ai\":false") && body.Contains("\"ok\":true");
            }
        }
        catch
        {
            return false;
        }
    }

    private void SetStatus(string text, bool error)
    {
        if (InvokeRequired)
        {
            BeginInvoke(new Action<string, bool>(SetStatus), text, error);
            return;
        }
        statusLabel.Text = text;
        statusLabel.ForeColor = error ? Color.FromArgb(255, 101, 119) : Color.FromArgb(66, 224, 155);
    }

    private void OpenUrl(string suffix)
    {
        if (!IsHealthy())
        {
            SetStatus("服务尚未就绪，请稍候再试", true);
            return;
        }
        Process.Start("http://127.0.0.1:" + Port + suffix);
    }

    private void OnFormClosing(object sender, FormClosingEventArgs e)
    {
        if (serverProcess != null)
        {
            try
            {
                if (!serverProcess.HasExited)
                {
                    ProcessStartInfo info = new ProcessStartInfo("taskkill", "/PID " + serverProcess.Id + " /T /F");
                    info.UseShellExecute = false;
                    info.CreateNoWindow = true;
                    Process.Start(info);
                }
            }
            catch
            {
                // best effort
            }
        }
    }

    [STAThread]
    public static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new CodeExamLauncher());
    }
}