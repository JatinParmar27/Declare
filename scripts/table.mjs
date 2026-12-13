import { execFile, spawn } from "node:child_process";
import { platform } from "node:os";

if (platform() === "win32") {
  execFile(
    "netsh",
    ["advfirewall", "firewall", "delete", "rule", "name=Declare table"],
    () => {
      execFile(
        "netsh",
        [
          "advfirewall",
          "firewall",
          "add",
          "rule",
          "name=Declare table",
          "dir=in",
          "action=allow",
          "protocol=TCP",
          "localport=5173",
          "profile=any",
        ],
        (error) => {
          if (error) {
            console.warn("Windows Firewall may block other phones. Allow inbound TCP port 5173 on public networks, then start the table again from an administrator terminal.");
          } else {
            console.log("Windows Firewall allows other phones on TCP port 5173, including a phone hotspot.");
          }
        },
      );
    },
  );
}

const server = spawn("node", ["src/server/index.ts"], { stdio: "inherit", shell: true });
const web = spawn("npm", ["--prefix", "web", "run", "dev"], { stdio: "inherit", shell: true });

function stop() {
  server.kill();
  web.kill();
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
server.on("exit", stop);
web.on("exit", stop);
