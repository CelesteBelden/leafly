import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { SecretStore } from "./index";
import { dataDir } from "../paths";

const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

/**
 * Encrypts each secret with Windows DPAPI (CurrentUser scope), so only this Windows user on
 * this machine can decrypt it. Values travel over stdin, never on a command line.
 * Ciphertext is stored at data/secrets/<name>.dpapi.
 */
export class DpapiSecretStore implements SecretStore {
  constructor(private readonly dir = path.join(dataDir(), "secrets")) {}

  async get(name: string): Promise<string | undefined> {
    let blob: string;
    try {
      blob = await readFile(this.file(name), "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw e;
    }
    return Buffer.from(await dpapi("Unprotect", blob), "base64").toString("utf8");
  }

  async set(name: string, value: string): Promise<void> {
    const blob = await dpapi("Protect", Buffer.from(value, "utf8").toString("base64"));
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.file(name), blob, "utf8");
  }

  async delete(name: string): Promise<void> {
    await rm(this.file(name), { force: true });
  }

  private file(name: string): string {
    if (!NAME.test(name)) throw new Error(`Invalid secret name: ${name}`);
    return path.join(this.dir, `${name}.dpapi`);
  }
}

// Reads base64 from stdin, writes base64 to stdout. Windows PowerShell 5.1 ships with every
// Windows install and always has System.Security.Cryptography.ProtectedData.
const script = (op: "Protect" | "Unprotect") => `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$in = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())
$entropy = [Text.Encoding]::UTF8.GetBytes('leafly-secret-store-v1')
$out = [Security.Cryptography.ProtectedData]::${op}($in, $entropy, 'CurrentUser')
[Console]::Out.Write([Convert]::ToBase64String($out))
`;

function dpapi(op: "Protect" | "Unprotect", inputBase64: string): Promise<string> {
  if (process.platform !== "win32") {
    return Promise.reject(new Error("DpapiSecretStore only works on Windows"));
  }
  const encoded = Buffer.from(script(op), "utf16le").toString("base64");
  return new Promise((resolve, reject) => {
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
      { stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve(stdout.trim()) : reject(new Error(`DPAPI ${op} failed: ${stderr.trim()}`)),
    );
    child.stdin.end(inputBase64);
  });
}
