interface ChatBox {
  x: number
  y: number
  width: number
  height: number
  isInView: boolean
  offCenter: number
}

interface Window {
  __labels: {
    matches: number[]
    log: number[]
    build: number
    setZoom(zoom: number): void
    offset(): number[]
    center(index: number): number[]
    heightOff(): number
    widthOff(zoom: number): number
  }
  __stream: {
    total: number
    cost: number[]
    said(): number
    start(): void
    off(): { letters: number[]; max: number }
  }
  __chat: {
    n: number
    matches: number[]
    log: { at: number; shown?: number; row?: number }[]
    longTasks: number[]
    timings: Record<string, number>
    resize(width: number): Promise<Record<string, number>>
    truth(index: number): ChatBox | null
    origin(): { x: number; y: number }
  }
}
