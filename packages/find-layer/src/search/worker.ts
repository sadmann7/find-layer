import { engine, type EngineMessage } from "./engine"

const scope = globalThis as unknown as {
  postMessage(message: unknown): void
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<EngineMessage>) => void,
  ): void
}
const receive = engine((reply) => scope.postMessage(reply))
scope.addEventListener("message", (event) => receive(event.data))
