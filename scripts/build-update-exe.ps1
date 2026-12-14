$source = @'
using System;
using System.Diagnostics;

class Program {
  static int Main(string[] args) {
    string node = @"C:\Users\hasee\AppData\Roaming\fnm\node-versions\v24.22.3\installation\node.exe";
    string script = @"L:\gitpro\A\scripts\update-a.mjs";
    string extra = args.Length > 0 ? " " + string.Join(" ", args) : "";
    var info = new ProcessStartInfo(node, "\"" + script + "\"" + extra);
    info.UseShellExecute = false;
    var process = Process.Start(info);
    process.WaitForExit();
    if (!Console.IsInputRedirected) {
      Console.WriteLine();
      Console.WriteLine("Press any key to close...");
      Console.ReadKey();
    }
    return process.ExitCode;
  }
}
'@

New-Item -ItemType Directory -Force -Path 'L:\gitpro\A\tools' | Out-Null
$target = 'L:\gitpro\A\tools\AUpdate.exe'
if (Test-Path $target) { Remove-Item $target -Force }
Add-Type -TypeDefinition $source -OutputAssembly $target -OutputType ConsoleApplication
if (Test-Path $target) { 'built: ' + (Get-Item $target).Length + ' bytes' } else { 'build failed' }
