import type { Message } from "./chat.tsx"

const words =
  "the list keeps every message in order while people scroll back to read what was decided about pricing and who agreed to ship it before friday afternoon so nobody has to ask the same thing twice in one week".split(
    " ",
  )

function randomFrom(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647
}

export function sentence(count: number, random: () => number) {
  return Array.from(
    { length: count },
    () => words[Math.floor(random() * words.length)],
  ).join(" ")
}

const BODIES = 400

/** Markdown bodies, a few of them taller than the window when `isTall`. */
export function makeBodies(isTall: boolean) {
  const random = randomFrom(11)
  return Array.from({ length: BODIES }, (_, k) => {
    const size = random() < 0.6 ? 3 + random() * 14 : 18 + random() * 60
    const total = Math.ceil(size * (isTall && random() < 0.3 ? 9 : 1))
    const part = () => sentence(Math.ceil(total / 3), random)
    if (k % 9 === 4)
      return `${part()}\n\n- ${sentence(5, random)}\n- **${sentence(2, random)}** ${part()}\n- ${sentence(4, random)}`
    if (k % 9 === 7)
      return `${part()}\n\n\`\`\`sh\npnpm install\npnpm build --filter=web\n\`\`\`\n\n${part()}`
    if (k % 3 === 1)
      return `${part()} **${sentence(2, random)}** ${part()} \`pnpm build\` ${part()} [the notes](#notes).`
    return `${part()} ${part()}`
  })
}

const scripts = {
  bn: "আজ সকালে আমরা দাম নিয়ে কথা বলেছি এবং সবাই রাজি হয়েছে যে শুক্রবার বিকেলে এটি প্রকাশ করা হবে তাই একই প্রশ্ন আবার করতে হবে না",
  ar: "تحدثنا هذا الصباح عن الأسعار واتفق الجميع على أن يتم النشر بعد ظهر يوم الجمعة حتى لا يسأل أحد السؤال نفسه مرتين في أسبوع واحد",
  ja: "今朝は 価格に ついて 話し合い 全員が 金曜日の 午後に 公開する ことに 同意した ので 同じ 質問を 二度 する 必要は ありません",
  mixed:
    "the release تحدثنا هذا ships on الجمعة after pnpm build দাম নিয়ে and everyone agreed واتفق الجميع at 15:30 today",
  paragraphs: words.join(" "),
}

export type Script = keyof typeof scripts

export const scriptWords: Record<Script, string> = {
  bn: "অনুসন্ধানশব্দ",
  ar: "كلمةالبحث",
  ja: "検索語句",
  mixed: "mango بحث",
  paragraphs: "mangotrio",
}

/** Plain messages in one script, some with line breaks, as `makeMessages` lays them out. */
export function makeScriptMessages(n: number, script: Script) {
  const random = randomFrom(17)
  const list = scripts[script].split(" ")
  const word = scriptWords[script]
  const space = script === "ja" ? "" : " "
  const say = (count: number) =>
    Array.from(
      { length: count },
      () => list[Math.floor(random() * list.length)],
    ).join(space)
  const breaks = script === "paragraphs" ? ["\n\n", "\n", "\n\n\n"] : [space]
  const bodies = Array.from({ length: BODIES }, (_, k) =>
    [say(4 + random() * 30), say(3 + random() * 20), say(5)].join(
      breaks[k % breaks.length],
    ),
  )
  const matches = [0.305, 0.61, 0.9].map((part) => Math.floor(n * part) + 7)
  const match = [say(22), `${say(6)}${space}${word}${space}${say(9)}`, say(8)]
  const messages = Array.from({ length: n }, (_, i): Message => {
    const isMine = i % 3 === 1
    return {
      id: String(i),
      author: isMine ? "You" : "Sam",
      isMine,
      text: matches.includes(i)
        ? match.join(breaks[0])
        : bodies[i % bodies.length],
    }
  })
  return { messages, matches }
}

/** Three messages hold the word, deep inside them when `isTall`. */
export function makeMessages(n: number, word: string, isTall = false) {
  const bodies = makeBodies(isTall)
  const matches = [0.305, 0.61, 0.9].map((part) => Math.floor(n * part) + 7)
  const random = randomFrom(29)
  const before = sentence(isTall ? 620 : 19, random)
  const after = sentence(isTall ? 90 : 24, random)
  const messages = Array.from({ length: n }, (_, i): Message => {
    const isMine = i % 3 === 1
    return {
      id: String(i),
      author: isMine ? "You" : "Sam",
      isMine,
      text: matches.includes(i)
        ? `${before}\n\nThen *${word}* ${after}`
        : bodies[i % bodies.length],
    }
  })
  return { messages, matches }
}

export const reply =
  "Here is what I found about the **mangotrio** export. It fails because the worker `closes early` and the queue keeps one item.\n\n" +
  "1. The **second pass** reads the same file again.\n2. The total is then wrong by one page.\n\n" +
  "The fix reads the file once and keeps the first total, so both passes agree with the page count. ".repeat(
    5,
  ) +
  "\n\n```sh\npnpm test --filter=export\n```\n\nThe mangotrio case passes after the change."
