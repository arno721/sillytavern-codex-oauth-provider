using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace CodexOAuthInstallerGui
{
    internal enum InstallerOperation
    {
        Preview,
        Install,
        Rollback,
        Uninstall,
    }

    internal sealed class PendingOperation
    {
        public readonly InstallerOperation Operation;
        public readonly string Target;
        public readonly bool Force;
        public readonly bool NoBuild;

        public PendingOperation(InstallerOperation operation, string target, bool force, bool noBuild)
        {
            Operation = operation;
            Target = target;
            Force = force;
            NoBuild = noBuild;
        }
    }

    internal sealed class InstallerForm : Form
    {
        private const string PayloadResourceName = "CodexOAuthPayload.zip";
        private readonly TextBox targetTextBox;
        private readonly CheckBox buildFrontendCheckBox;
        private readonly CheckBox forceCheckBox;
        private readonly Button browseButton;
        private readonly ComboBox detectedTargetsComboBox;
        private readonly Button findPathsButton;
        private readonly Button previewButton;
        private readonly Button installButton;
        private readonly Button rollbackButton;
        private readonly Button uninstallButton;
        private readonly Button closeButton;
        private readonly RichTextBox logTextBox;
        private readonly Label statusLabel;
        private readonly PendingOperation pendingOperation;

        private string extractionDirectory;
        private string installerScript;
        private bool isBusy;
        private bool isSearching;
        private bool isApplyingDetectedTarget;
        private bool targetEditedByUser;

        [STAThread]
        public static void Main(string[] args)
        {
            if (args != null && args.Length == 1 && string.Equals(args[0], "--self-test", StringComparison.Ordinal))
            {
                Environment.ExitCode = RunSelfTest();
                return;
            }

            PendingOperation pending;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(TryParseElevatedOperation(args, out pending) ? new InstallerForm(pending) : new InstallerForm());
        }

        public InstallerForm(PendingOperation pendingOperation = null)
        {
            this.pendingOperation = pendingOperation;
            Text = "Codex（ChatGPT）OAuth 安裝器";
            StartPosition = FormStartPosition.CenterScreen;
            MinimumSize = new Size(760, 500);
            Size = new Size(860, 620);

            var layout = new TableLayoutPanel();
            layout.Dock = DockStyle.Fill;
            layout.Padding = new Padding(14);
            layout.AutoSize = false;
            layout.ColumnCount = 3;
            layout.RowCount = 6;
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            Controls.Add(layout);

            var heading = new Label();
            heading.AutoSize = true;
            heading.Text = "將 Codex（ChatGPT）OAuth Provider 安裝到 SillyTavern";
            heading.Font = new Font(Font, FontStyle.Bold);
            heading.Margin = new Padding(0, 0, 0, 10);
            layout.SetColumnSpan(heading, 3);
            layout.Controls.Add(heading, 0, 0);

            var targetLabel = new Label();
            targetLabel.Text = "SillyTavern 資料夾：";
            targetLabel.AutoSize = true;
            targetLabel.Anchor = AnchorStyles.Left;
            layout.Controls.Add(targetLabel, 0, 1);

            targetTextBox = new TextBox();
            targetTextBox.Dock = DockStyle.Fill;
            targetTextBox.Margin = new Padding(8, 3, 8, 3);
            targetTextBox.TextChanged += delegate
            {
                if (!isApplyingDetectedTarget) targetEditedByUser = true;
                RefreshInstallMode();
            };
            layout.Controls.Add(targetTextBox, 1, 1);

            browseButton = new Button();
            browseButton.Text = "瀏覽...";
            browseButton.AutoSize = true;
            browseButton.Click += delegate { BrowseForTarget(); };
            layout.Controls.Add(browseButton, 2, 1);

            var detectedLabel = new Label();
            detectedLabel.Text = "自動找到的路徑：";
            detectedLabel.AutoSize = true;
            detectedLabel.Anchor = AnchorStyles.Left;
            layout.Controls.Add(detectedLabel, 0, 2);

            detectedTargetsComboBox = new ComboBox();
            detectedTargetsComboBox.DropDownStyle = ComboBoxStyle.DropDownList;
            detectedTargetsComboBox.Dock = DockStyle.Fill;
            detectedTargetsComboBox.Margin = new Padding(8, 3, 8, 3);
            detectedTargetsComboBox.SelectedIndexChanged += delegate
            {
                if (isApplyingDetectedTarget) return;
                string selected = detectedTargetsComboBox.SelectedItem as string;
                if (string.IsNullOrWhiteSpace(selected)) return;
                isApplyingDetectedTarget = true;
                targetTextBox.Text = selected;
                targetEditedByUser = true;
                isApplyingDetectedTarget = false;
            };
            layout.Controls.Add(detectedTargetsComboBox, 1, 2);

            findPathsButton = new Button();
            findPathsButton.Text = "重新搜尋";
            findPathsButton.AutoSize = true;
            findPathsButton.Click += delegate { FindTargetsAsync(); };
            layout.Controls.Add(findPathsButton, 2, 2);

            var options = new FlowLayoutPanel();
            options.AutoSize = true;
            options.Dock = DockStyle.Fill;
            options.FlowDirection = FlowDirection.LeftToRight;
            options.Margin = new Padding(0, 8, 0, 8);
            layout.SetColumnSpan(options, 3);
            layout.Controls.Add(options, 0, 3);

            buildFrontendCheckBox = new CheckBox();
            buildFrontendCheckBox.Text = "建置前端檔案";
            buildFrontendCheckBox.Checked = true;
            buildFrontendCheckBox.AutoSize = true;
            options.Controls.Add(buildFrontendCheckBox);

            forceCheckBox = new CheckBox();
            forceCheckBox.Text = "覆蓋既有的 Codex Provider（更新時自動啟用）";
            forceCheckBox.AutoSize = true;
            forceCheckBox.Margin = new Padding(18, 3, 3, 3);
            options.Controls.Add(forceCheckBox);

            logTextBox = new RichTextBox();
            logTextBox.Dock = DockStyle.Fill;
            logTextBox.ReadOnly = true;
            logTextBox.BackColor = Color.White;
            logTextBox.Font = new Font(FontFamily.GenericMonospace, 9.0f);
            logTextBox.Margin = new Padding(0, 0, 0, 10);
            layout.SetColumnSpan(logTextBox, 3);
            layout.Controls.Add(logTextBox, 0, 4);

            var footer = new TableLayoutPanel();
            footer.AutoSize = true;
            footer.Dock = DockStyle.Fill;
            footer.ColumnCount = 1;
            footer.RowCount = 2;
            footer.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            footer.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            footer.RowStyles.Add(new RowStyle(SizeType.Absolute, 38));
            layout.SetColumnSpan(footer, 3);
            layout.Controls.Add(footer, 0, 5);

            statusLabel = new Label();
            statusLabel.AutoSize = true;
            statusLabel.Anchor = AnchorStyles.Left;
            statusLabel.Margin = new Padding(0, 0, 0, 4);
            statusLabel.Text = "正在準備內嵌安裝內容...";
            footer.Controls.Add(statusLabel, 0, 0);

            var buttons = new FlowLayoutPanel();
            buttons.AutoSize = false;
            buttons.FlowDirection = FlowDirection.LeftToRight;
            buttons.WrapContents = false;
            buttons.Dock = DockStyle.Fill;
            buttons.Margin = new Padding(0);
            footer.Controls.Add(buttons, 0, 1);

            previewButton = new Button();
            previewButton.Text = "預覽變更";
            previewButton.AutoSize = true;
            previewButton.Click += delegate { StartOperation(InstallerOperation.Preview); };
            buttons.Controls.Add(previewButton);

            installButton = new Button();
            installButton.Text = "安裝／更新";
            installButton.AutoSize = true;
            installButton.Click += delegate { StartOperation(InstallerOperation.Install); };
            buttons.Controls.Add(installButton);

            rollbackButton = new Button();
            rollbackButton.Text = "還原";
            rollbackButton.AutoSize = true;
            rollbackButton.Click += delegate { StartOperation(InstallerOperation.Rollback); };
            buttons.Controls.Add(rollbackButton);

            uninstallButton = new Button();
            uninstallButton.Text = "刪除外掛";
            uninstallButton.AutoSize = true;
            uninstallButton.Click += delegate { StartOperation(InstallerOperation.Uninstall); };
            buttons.Controls.Add(uninstallButton);

            closeButton = new Button();
            closeButton.Text = "關閉";
            closeButton.AutoSize = true;
            closeButton.Click += delegate { Close(); };
            buttons.Controls.Add(closeButton);

            try
            {
                extractionDirectory = ExtractPayload(out installerScript);
                statusLabel.Text = "已準備完成。請選擇含有 package.json 的 SillyTavern 資料夾。";
                AppendLog("已成功解壓內嵌安裝內容。");
                AppendLog("新安裝會在帳號可用時優先選擇 gpt-5.6-luna。");
                RefreshInstallMode();
                if (this.pendingOperation != null)
                {
                    isApplyingDetectedTarget = true;
                    targetTextBox.Text = this.pendingOperation.Target;
                    isApplyingDetectedTarget = false;
                    forceCheckBox.Checked = this.pendingOperation.Force;
                    buildFrontendCheckBox.Checked = !this.pendingOperation.NoBuild;
                    AppendLog("已使用系統管理員權限重新啟動，將繼續原本的操作。");
                    BeginInvoke(new Action(delegate { StartOperation(this.pendingOperation.Operation); }));
                }
                else
                {
                    FindTargetsAsync();
                }
            }
            catch (Exception error)
            {
                installerScript = null;
                statusLabel.Text = "無法準備內嵌安裝內容。";
                targetTextBox.Enabled = false;
                buildFrontendCheckBox.Enabled = false;
                forceCheckBox.Enabled = false;
                browseButton.Enabled = false;
                detectedTargetsComboBox.Enabled = false;
                findPathsButton.Enabled = false;
                previewButton.Enabled = false;
                installButton.Enabled = false;
                rollbackButton.Enabled = false;
                uninstallButton.Enabled = false;
                AppendLog(error.ToString());
                MessageBox.Show(this, error.Message, "Codex OAuth 安裝器", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        protected override void OnFormClosing(FormClosingEventArgs eventArgs)
        {
            if (isBusy)
            {
                eventArgs.Cancel = true;
                MessageBox.Show(this, "請等待目前的操作完成。", "Codex OAuth 安裝器", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            DeleteDirectoryQuietly(extractionDirectory);
            base.OnFormClosing(eventArgs);
        }

        private void BrowseForTarget()
        {
            using (var dialog = new FolderBrowserDialog())
            {
                dialog.Description = "選擇含有 package.json 的 SillyTavern 資料夾";
                dialog.ShowNewFolderButton = false;
                if (Directory.Exists(targetTextBox.Text)) dialog.SelectedPath = targetTextBox.Text;
                if (dialog.ShowDialog(this) == DialogResult.OK) targetTextBox.Text = dialog.SelectedPath;
            }
        }

        private void FindTargetsAsync()
        {
            if (isBusy || isSearching || string.IsNullOrEmpty(installerScript)) return;
            isSearching = true;
            findPathsButton.Enabled = false;
            statusLabel.Text = "正在搜尋常用位置與本機磁碟中的 SillyTavern...";
            ThreadPool.QueueUserWorkItem(delegate
            {
                List<string> targets = FindSillyTavernTargets();
                if (IsDisposed) return;
                BeginInvoke(new Action(delegate
                {
                    isSearching = false;
                    if (!isBusy) findPathsButton.Enabled = true;
                    detectedTargetsComboBox.BeginUpdate();
                    detectedTargetsComboBox.Items.Clear();
                    foreach (string target in targets) detectedTargetsComboBox.Items.Add(target);
                    detectedTargetsComboBox.EndUpdate();
                    if (targets.Count == 0)
                    {
                        statusLabel.Text = "沒有自動找到相容的 SillyTavern 資料夾，請按「瀏覽...」選取。";
                        AppendLog("自動路徑搜尋沒有找到相容的目標資料夾。");
                        return;
                    }
                    if (!targetEditedByUser)
                    {
                        isApplyingDetectedTarget = true;
                        detectedTargetsComboBox.SelectedIndex = 0;
                        targetTextBox.Text = targets[0];
                        isApplyingDetectedTarget = false;
                    }
                    if (targets.Count == 1)
                    {
                        statusLabel.Text = "已找到 SillyTavern：" + targets[0];
                    }
                    else
                    {
                        statusLabel.Text = "已找到 " + targets.Count + " 個 SillyTavern 資料夾，已優先選擇：" + targets[0];
                    }
                    AppendLog("自動路徑搜尋找到 " + targets.Count + " 個相容目標。優先選擇：" + targets[0]);
                }));
            });
        }

        private void StartOperation(InstallerOperation operation)
        {
            if (isBusy) return;
            if (string.IsNullOrEmpty(installerScript) || !File.Exists(installerScript))
            {
                MessageBox.Show(this, "內嵌安裝內容無法使用。", "Codex OAuth 安裝器", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }

            string target = targetTextBox.Text.Trim();
            if (target.Length == 0 || !Directory.Exists(target))
            {
                MessageBox.Show(this, "請先選擇存在的 SillyTavern 資料夾。", "Codex OAuth 安裝器", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            if (!File.Exists(Path.Combine(target, "package.json")))
            {
                MessageBox.Show(this, "所選資料夾不含 package.json。", "Codex OAuth 安裝器", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }

            if (operation != InstallerOperation.Preview && RequiresElevation(target) && !IsProcessElevated())
            {
                AppendLog("目標位於受保護的系統資料夾；正在要求系統管理員權限以完成安裝。");
                if (RelaunchElevated(operation, target, forceCheckBox.Checked, !buildFrontendCheckBox.Checked))
                {
                    Close();
                }
                return;
            }

            if (operation == InstallerOperation.Uninstall)
            {
                DialogResult confirmation = MessageBox.Show(
                    this,
                    "將刪除 Codex OAuth 外掛、Provider 註冊檔與前端檔案，並移除由本安裝器加入的串接程式。操作前會自動建立可還原的備份。要繼續嗎？",
                    "確認刪除外掛",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Warning,
                    MessageBoxDefaultButton.Button2);
                if (confirmation != DialogResult.Yes) return;
            }

            bool isExistingProvider = HasInstalledProvider(target);
            List<string> arguments = BuildOperationArguments(
                operation,
                target,
                forceCheckBox.Checked,
                !buildFrontendCheckBox.Checked,
                isExistingProvider);

            SetBusy(true);
            statusLabel.Text = GetOperationProgressText(operation);
            AppendLog(string.Empty);
            if (isExistingProvider && (operation == InstallerOperation.Preview || operation == InstallerOperation.Install))
            {
                AppendLog(operation == InstallerOperation.Preview
                    ? "已偵測到既有 Codex Provider；預覽將使用更新模式（--force），不會寫入檔案。"
                    : "已偵測到既有 Codex Provider；將自動建立備份後更新（--force）。");
            }
            AppendLog("> node " + QuoteArgument(installerScript) + " " + BuildArgumentString(arguments));
            string node = ResolveNodeExecutable(target);
            ThreadPool.QueueUserWorkItem(delegate
            {
                int exitCode = RunNodeInstaller(node, arguments);
                FinishOperation(operation, exitCode);
            });
        }

        private int RunNodeInstaller(string node, IList<string> arguments)
        {
            var startInfo = new ProcessStartInfo();
            startInfo.FileName = node;
            startInfo.Arguments = QuoteArgument(installerScript) + " " + BuildArgumentString(arguments);
            startInfo.WorkingDirectory = Path.GetDirectoryName(installerScript);
            startInfo.UseShellExecute = false;
            startInfo.CreateNoWindow = true;
            startInfo.RedirectStandardOutput = true;
            startInfo.RedirectStandardError = true;
            startInfo.StandardOutputEncoding = Encoding.UTF8;
            startInfo.StandardErrorEncoding = Encoding.UTF8;

            try
            {
                using (var process = new Process())
                {
                    process.StartInfo = startInfo;
                    process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs eventArgs)
                    {
                        if (!string.IsNullOrEmpty(eventArgs.Data)) AppendLog(eventArgs.Data);
                    };
                    process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs eventArgs)
                    {
                        if (!string.IsNullOrEmpty(eventArgs.Data)) AppendLog("錯誤：" + eventArgs.Data);
                    };
                    if (!process.Start()) throw new InvalidOperationException("無法啟動 node.exe。");
                    process.BeginOutputReadLine();
                    process.BeginErrorReadLine();
                    process.WaitForExit();
                    return process.ExitCode;
                }
            }
            catch (Exception error)
            {
                AppendLog("錯誤：" + error.Message);
                AppendLog("請安裝 Node.js，或先啟動一次 SillyTavern，讓 node.exe 可從 PATH 使用。");
                return -1;
            }
        }

        private void FinishOperation(InstallerOperation operation, int exitCode)
        {
            if (IsDisposed) return;
            BeginInvoke(new Action(delegate
            {
                SetBusy(false);
                if (exitCode == 0)
                {
                    statusLabel.Text = GetOperationCompletedText(operation);
                    AppendLog("操作成功完成（結束代碼 0）。");
                }
                else
                {
                    statusLabel.Text = "操作沒有完成，請查看上方紀錄。";
                    AppendLog("操作結束代碼：" + exitCode + "。");
                }
            }));
        }

        private static string GetOperationProgressText(InstallerOperation operation)
        {
            switch (operation)
            {
                case InstallerOperation.Preview:
                    return "正在預覽目標變更...";
                case InstallerOperation.Rollback:
                    return "正在還原最近的備份...";
                case InstallerOperation.Uninstall:
                    return "正在刪除 Codex OAuth 外掛...";
                default:
                    return "正在安裝或更新外掛...";
            }
        }

        private static string GetOperationCompletedText(InstallerOperation operation)
        {
            switch (operation)
            {
                case InstallerOperation.Preview:
                    return "預覽完成。";
                case InstallerOperation.Rollback:
                    return "還原完成。請重新啟動 SillyTavern，並在瀏覽器按 Ctrl+F5。";
                case InstallerOperation.Uninstall:
                    return "外掛已刪除。請重新啟動 SillyTavern，並在瀏覽器按 Ctrl+F5。";
                default:
                    return "安裝完成。請重新啟動 SillyTavern，並在瀏覽器按 Ctrl+F5。";
            }
        }

        private void SetBusy(bool busy)
        {
            isBusy = busy;
            targetTextBox.Enabled = !busy;
            buildFrontendCheckBox.Enabled = !busy;
            forceCheckBox.Enabled = !busy;
            browseButton.Enabled = !busy;
            detectedTargetsComboBox.Enabled = !busy;
            findPathsButton.Enabled = !busy && !isSearching;
            previewButton.Enabled = !busy;
            installButton.Enabled = !busy;
            rollbackButton.Enabled = !busy;
            uninstallButton.Enabled = !busy;
            closeButton.Enabled = !busy;
        }

        private void RefreshInstallMode()
        {
            if (installButton == null || forceCheckBox == null) return;
            bool isUpdate = HasInstalledProvider(targetTextBox == null ? null : targetTextBox.Text.Trim());
            installButton.Text = isUpdate ? "更新外掛" : "安裝外掛";
            forceCheckBox.Text = isUpdate
                ? "已偵測既有 Provider：更新時自動建立備份並覆蓋"
                : "覆蓋既有的 Codex Provider（更新時自動啟用）";
        }

        private void AppendLog(string text)
        {
            if (IsDisposed) return;
            if (InvokeRequired)
            {
                BeginInvoke(new Action<string>(AppendLog), text);
                return;
            }
            logTextBox.AppendText(text + Environment.NewLine);
            logTextBox.SelectionStart = logTextBox.TextLength;
            logTextBox.ScrollToCaret();
        }

        private static string ResolveNodeExecutable(string target)
        {
            var candidates = new List<string>();
            if (!string.IsNullOrEmpty(target)) candidates.Add(Path.Combine(target, "node.exe"));
            string programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            if (!string.IsNullOrEmpty(programFiles)) candidates.Add(Path.Combine(programFiles, "nodejs", "node.exe"));
            string pathValue = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
            foreach (string entry in pathValue.Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
            {
                string candidate = Path.Combine(entry.Trim(), "node.exe");
                candidates.Add(candidate);
            }
            foreach (string candidate in candidates)
            {
                if (File.Exists(candidate)) return candidate;
            }
            return "node.exe";
        }

        private static List<string> BuildOperationArguments(
            InstallerOperation operation,
            string target,
            bool forceRequested,
            bool noBuild,
            bool hasExistingProvider)
        {
            var arguments = new List<string>();
            arguments.Add("--target");
            arguments.Add(target);
            // The button is explicitly an update action. An already-installed
            // provider must therefore receive --force; the Node installer will
            // create a rollback backup before replacing any files.
            if ((operation == InstallerOperation.Preview || operation == InstallerOperation.Install)
                && (hasExistingProvider || forceRequested))
            {
                arguments.Add("--force");
            }
            if (operation == InstallerOperation.Preview)
            {
                arguments.Add("--dry-run");
            }
            else if (operation == InstallerOperation.Rollback)
            {
                arguments.Add("--rollback");
            }
            else if (operation == InstallerOperation.Uninstall)
            {
                arguments.Add("--uninstall");
            }
            else if (noBuild)
            {
                arguments.Add("--no-build");
            }
            return arguments;
        }

        private static List<string> BuildElevatedLaunchArguments(
            InstallerOperation operation,
            string target,
            bool forceRequested,
            bool noBuild)
        {
            var arguments = new List<string>();
            arguments.Add("--elevated-operation");
            arguments.Add(operation.ToString());
            arguments.Add("--target");
            arguments.Add(target);
            if (forceRequested) arguments.Add("--force");
            if (noBuild) arguments.Add("--no-build");
            return arguments;
        }

        private static bool TryParseElevatedOperation(string[] args, out PendingOperation pending)
        {
            pending = null;
            if (args == null || args.Length == 0) return false;
            InstallerOperation operation = InstallerOperation.Install;
            bool operationProvided = false;
            string target = null;
            bool force = false;
            bool noBuild = false;
            for (int index = 0; index < args.Length; index++)
            {
                string argument = args[index];
                if (string.Equals(argument, "--elevated-operation", StringComparison.OrdinalIgnoreCase))
                {
                    if (++index >= args.Length || !Enum.TryParse(args[index], true, out operation)) return false;
                    operationProvided = true;
                }
                else if (string.Equals(argument, "--target", StringComparison.OrdinalIgnoreCase))
                {
                    if (++index >= args.Length) return false;
                    target = args[index];
                }
                else if (string.Equals(argument, "--force", StringComparison.OrdinalIgnoreCase))
                {
                    force = true;
                }
                else if (string.Equals(argument, "--no-build", StringComparison.OrdinalIgnoreCase))
                {
                    noBuild = true;
                }
                else
                {
                    return false;
                }
            }
            if (!operationProvided || string.IsNullOrWhiteSpace(target)) return false;
            pending = new PendingOperation(operation, target, force, noBuild);
            return true;
        }

        private bool RelaunchElevated(InstallerOperation operation, string target, bool forceRequested, bool noBuild)
        {
            try
            {
                string executable = Assembly.GetExecutingAssembly().Location;
                var startInfo = new ProcessStartInfo();
                startInfo.FileName = executable;
                startInfo.Arguments = BuildArgumentString(BuildElevatedLaunchArguments(operation, target, forceRequested, noBuild));
                startInfo.WorkingDirectory = Path.GetDirectoryName(executable);
                startInfo.UseShellExecute = true;
                startInfo.Verb = "runas";
                Process.Start(startInfo);
                return true;
            }
            catch (Exception error)
            {
                AppendLog("無法取得系統管理員權限：" + error.Message);
                AppendLog("請在 Windows 的 UAC 提示中選擇「是」，然後安裝器會自動繼續。");
                return false;
            }
        }

        private static bool IsProcessElevated()
        {
            using (WindowsIdentity identity = WindowsIdentity.GetCurrent())
            {
                var principal = new WindowsPrincipal(identity);
                return principal.IsInRole(WindowsBuiltInRole.Administrator);
            }
        }

        private static bool RequiresElevation(string target)
        {
            return IsPathInside(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), target)
                || IsPathInside(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), target)
                || IsPathInside(Environment.GetFolderPath(Environment.SpecialFolder.Windows), target);
        }

        private static bool IsPathInside(string parent, string candidate)
        {
            if (string.IsNullOrWhiteSpace(parent) || string.IsNullOrWhiteSpace(candidate)) return false;
            try
            {
                string normalizedParent = Path.GetFullPath(parent).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
                string normalizedCandidate = Path.GetFullPath(candidate).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
                if (string.Equals(normalizedParent, normalizedCandidate, StringComparison.OrdinalIgnoreCase)) return true;
                return normalizedCandidate.StartsWith(normalizedParent + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase);
            }
            catch (ArgumentException)
            {
                return false;
            }
        }

        private static bool HasInstalledProvider(string target)
        {
            if (string.IsNullOrWhiteSpace(target) || !Directory.Exists(target)) return false;
            return Directory.Exists(Path.Combine(target, "plugins", "codex-oauth"));
        }

        private static List<string> FindSillyTavernTargets()
        {
            var targets = new List<string>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            string executableDirectory = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            AddAncestorTargets(executableDirectory, targets, seen);
            AddAncestorTargets(Directory.GetCurrentDirectory(), targets, seen);

            var commonParents = new List<string>();
            string userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            if (!string.IsNullOrEmpty(userProfile))
            {
                commonParents.Add(userProfile);
                commonParents.Add(Path.Combine(userProfile, "Desktop"));
                commonParents.Add(Path.Combine(userProfile, "Documents"));
                commonParents.Add(Path.Combine(userProfile, "Downloads"));
                commonParents.Add(Path.Combine(userProfile, "OneDrive"));
            }
            commonParents.Add(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData));
            commonParents.Add(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData));
            commonParents.Add(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles));
            commonParents.Add(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86));

            foreach (string parent in commonParents)
            {
                AddSillyTavernTarget(parent, targets, seen);
                AddDirectChildTargets(parent, targets, seen);
                AddLauncherTargets(parent, targets, seen);
            }

            var driveRoots = new List<string>();
            var driveRootsSeen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            string executableDriveRoot = string.IsNullOrEmpty(executableDirectory) ? null : Path.GetPathRoot(executableDirectory);
            if (!string.IsNullOrEmpty(executableDriveRoot) && driveRootsSeen.Add(executableDriveRoot)) driveRoots.Add(executableDriveRoot);
            foreach (DriveInfo drive in DriveInfo.GetDrives())
            {
                if (!drive.IsReady || (drive.DriveType != DriveType.Fixed && drive.DriveType != DriveType.Removable)) continue;
                string root = drive.RootDirectory.FullName;
                if (driveRootsSeen.Add(root)) driveRoots.Add(root);
            }
            foreach (string root in driveRoots)
            {
                AddSillyTavernTarget(root, targets, seen);
                AddDirectChildTargets(root, targets, seen);
                AddLauncherTargets(root, targets, seen);
            }
            targets.Sort(CompareSillyTavernTargets);
            return targets;
        }

        private static int CompareSillyTavernTargets(string left, string right)
        {
            int priorityCompare = GetSillyTavernTargetPriority(left).CompareTo(GetSillyTavernTargetPriority(right));
            if (priorityCompare != 0) return priorityCompare;
            return string.Compare(left, right, StringComparison.OrdinalIgnoreCase);
        }

        private static int GetSillyTavernTargetPriority(string target)
        {
            try
            {
                string name = new DirectoryInfo(target).Name;
                if (string.Equals(name, "SillyTavern", StringComparison.OrdinalIgnoreCase)) return 0;
                if (name.IndexOf("sillytavern", StringComparison.OrdinalIgnoreCase) >= 0) return 1;
            }
            catch (ArgumentException)
            {
            }
            return 2;
        }

        private static void AddAncestorTargets(string startingDirectory, List<string> targets, HashSet<string> seen)
        {
            if (string.IsNullOrEmpty(startingDirectory)) return;
            try
            {
                DirectoryInfo directory = new DirectoryInfo(startingDirectory);
                while (directory != null)
                {
                    AddSillyTavernTarget(directory.FullName, targets, seen);
                    directory = directory.Parent;
                }
            }
            catch (UnauthorizedAccessException)
            {
            }
            catch (IOException)
            {
            }
        }

        private static void AddDirectChildTargets(string parent, List<string> targets, HashSet<string> seen)
        {
            if (string.IsNullOrEmpty(parent) || !Directory.Exists(parent)) return;
            try
            {
                foreach (string child in Directory.GetDirectories(parent)) AddSillyTavernTarget(child, targets, seen);
            }
            catch (UnauthorizedAccessException)
            {
            }
            catch (IOException)
            {
            }
        }

        // The Windows Launcher keeps versioned SillyTavern installations below
        // "SillyTavern Launcher GUI\\data\\sillytavern\\<version>". A one-level
        // search of Program Files cannot reach that real server root.
        private static void AddLauncherTargets(string parent, List<string> targets, HashSet<string> seen)
        {
            if (string.IsNullOrEmpty(parent) || !Directory.Exists(parent)) return;
            try
            {
                foreach (string child in Directory.GetDirectories(parent))
                {
                    string name = Path.GetFileName(child);
                    if (name.IndexOf("sillytavern", StringComparison.OrdinalIgnoreCase) < 0
                        || name.IndexOf("launcher", StringComparison.OrdinalIgnoreCase) < 0) continue;
                    string versionsRoot = Path.Combine(child, "data", "sillytavern");
                    AddSillyTavernTarget(versionsRoot, targets, seen);
                    AddDirectChildTargets(versionsRoot, targets, seen);
                }
            }
            catch (UnauthorizedAccessException)
            {
            }
            catch (IOException)
            {
            }
        }

        private static void AddSillyTavernTarget(string candidate, List<string> targets, HashSet<string> seen)
        {
            if (string.IsNullOrEmpty(candidate)) return;
            try
            {
                string target = Path.GetFullPath(candidate);
                string root = Path.GetPathRoot(target);
                if (!string.Equals(target, root, StringComparison.OrdinalIgnoreCase)) target = target.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
                if (!seen.Add(target)) return;
                if (!File.Exists(Path.Combine(target, "package.json"))) return;
                if (!File.Exists(Path.Combine(target, "default", "config.yaml"))) return;
                if (!File.Exists(Path.Combine(target, "src", "endpoints", "backends", "chat-completions.js"))) return;
                if (!File.Exists(Path.Combine(target, "public", "scripts", "openai.js"))) return;
                targets.Add(target);
            }
            catch (UnauthorizedAccessException)
            {
            }
            catch (IOException)
            {
            }
            catch (ArgumentException)
            {
            }
        }

        private static string BuildArgumentString(IList<string> arguments)
        {
            var builder = new StringBuilder();
            for (int index = 0; index < arguments.Count; index++)
            {
                if (index > 0) builder.Append(' ');
                builder.Append(QuoteArgument(arguments[index]));
            }
            return builder.ToString();
        }

        private static string QuoteArgument(string value)
        {
            return "\"" + (value ?? string.Empty).Replace("\"", "\\\"") + "\"";
        }

        private static string ExtractPayload(out string script)
        {
            string root = Path.Combine(Path.GetTempPath(), "CodexOAuthGuiInstaller-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(root);
            string archive = Path.Combine(root, "payload.zip");
            try
            {
                using (Stream input = Assembly.GetExecutingAssembly().GetManifestResourceStream(PayloadResourceName))
                {
                if (input == null) throw new InvalidOperationException("找不到內嵌安裝內容。");
                    using (var output = new FileStream(archive, FileMode.Create, FileAccess.Write, FileShare.None))
                    {
                        input.CopyTo(output);
                    }
                }
                ZipFile.ExtractToDirectory(archive, root);
                foreach (string directory in Directory.GetDirectories(root))
                {
                    string candidate = Path.Combine(directory, "payload", "plugins", "codex-oauth", "scripts", "install-into-sillytavern.js");
                    if (File.Exists(candidate))
                    {
                        script = candidate;
                        return root;
                    }
                }
                throw new InvalidOperationException("內嵌安裝內容不含安裝器程式。");
            }
            catch
            {
                DeleteDirectoryQuietly(root);
                throw;
            }
        }

        private static int RunSelfTest()
        {
            string root = null;
            try
            {
                string script;
                root = ExtractPayload(out script);
                string pluginDirectory = Directory.GetParent(Directory.GetParent(script).FullName).FullName;
                if (!File.Exists(script)) return 1;
                if (Directory.Exists(Path.Combine(pluginDirectory, "data"))) return 1;
                List<string> updatePreview = BuildOperationArguments(InstallerOperation.Preview, "C:\\fixture", false, false, true);
                List<string> updateInstall = BuildOperationArguments(InstallerOperation.Install, "C:\\fixture", false, false, true);
                if (!updatePreview.Contains("--force") || !updatePreview.Contains("--dry-run")) return 1;
                if (!updateInstall.Contains("--force") || updateInstall.Contains("--dry-run")) return 1;
                List<string> elevatedArguments = BuildElevatedLaunchArguments(InstallerOperation.Install, "C:\\Program Files\\fixture", true, false);
                PendingOperation resumed;
                if (!TryParseElevatedOperation(elevatedArguments.ToArray(), out resumed)) return 1;
                if (resumed.Operation != InstallerOperation.Install || resumed.Target != "C:\\Program Files\\fixture" || !resumed.Force || resumed.NoBuild) return 1;
                return 0;
            }
            catch
            {
                return 1;
            }
            finally
            {
                DeleteDirectoryQuietly(root);
            }
        }

        private static void DeleteDirectoryQuietly(string directory)
        {
            if (string.IsNullOrEmpty(directory)) return;
            try
            {
                if (Directory.Exists(directory)) Directory.Delete(directory, true);
            }
            catch
            {
            }
        }
    }
}
