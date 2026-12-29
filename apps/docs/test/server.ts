import { spawn } from "node:child_process"
import { once } from "node:events"
import { createServer, type AddressInfo } from "node:net"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..")

export async function startServer(command: "start" | "dev") {
  const probe = createServer().listen(0)
  await once(probe, "listening")
  const { port } = probe.address() as AddressInfo
  probe.close()
  await once(probe, "close")
  const server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", command, "-p", String(port)],
    { cwd: root, stdio: ["ignore", "pipe", "inherit"] },
  )
  for await (const chunk of server.stdout.iterator({ destroyOnReturn: false }))
    if (String(chunk).includes("Ready")) break
  server.stdout.resume()
  return { server, url: `http://localhost:${port}/` }
}
