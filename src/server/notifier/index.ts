import { spawn } from "node:child_process";

/**
 * Sends the owner a notification. Locally that's a Windows toast; a cloud deployment would
 * swap in web push or email (docs/plan.md). Only four things notify: a Connection needing
 * Re-authentication, a Sync failing repeatedly, an Unusual charge, and a new Proposal.
 */
export interface Notifier {
  notify(title: string, body: string): Promise<void>;
}

/** Discards notifications; used when LEAFLY_NOTIFICATIONS=off (tests, development runs). */
export class SilentNotifier implements Notifier {
  async notify(): Promise<void> {}
}

// Windows PowerShell 5.1 ships with Windows and can reach the WinRT toast API with no extra
// install. PowerShell's own AppUserModelID is always registered, so the toast shows without
// Leafly installing a shortcut. Title and body arrive as JSON on stdin, never on a command line.
const TOAST_SCRIPT = `
$ErrorActionPreference = 'Stop'
$msg = [Console]::In.ReadToEnd() | ConvertFrom-Json
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$texts = $xml.GetElementsByTagName('text')
$texts.Item(0).AppendChild($xml.CreateTextNode($msg.title)) > $null
$texts.Item(1).AppendChild($xml.CreateTextNode($msg.body)) > $null
$appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
`;

export class WindowsToastNotifier implements Notifier {
  notify(title: string, body: string): Promise<void> {
    if (process.platform !== "win32") return Promise.resolve();
    const encoded = Buffer.from(TOAST_SCRIPT, "utf16le").toString("base64");
    return new Promise((resolve) => {
      const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
        stdio: ["pipe", "ignore", "pipe"],
        windowsHide: true,
      });
      let stderr = "";
      child.stderr.on("data", (d) => (stderr += d));
      // A notification that can't be shown must never break a Sync: log and carry on.
      child.on("error", (e) => (console.warn(`[leafly] notification failed: ${e.message}`), resolve()));
      child.on("close", (code) => {
        if (code !== 0) console.warn(`[leafly] notification failed: ${stderr.trim().split("\n")[0]}`);
        resolve();
      });
      child.stdin.end(JSON.stringify({ title: `Leafly: ${title}`, body }));
    });
  }
}

let notifier: Notifier | undefined;

export function getNotifier(): Notifier {
  notifier ??= process.env.LEAFLY_NOTIFICATIONS === "off" ? new SilentNotifier() : new WindowsToastNotifier();
  return notifier;
}
