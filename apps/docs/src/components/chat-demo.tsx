"use client"

import * as React from "react"
import dynamic from "next/dynamic"
import { ArrowDown, Square } from "lucide-react"
import {
  chatCount,
  chatMatch,
  createMessages,
  getStreamed,
  toMessages,
} from "@/components/chat-data"
import type { ChatListHandle, ChatView } from "@/components/chat-list"
import { DemoPane } from "@/components/demo-pane"
import { LoadHold } from "@/components/load-hold"
import { STRIP_CELLS } from "@/lib/before-paint"
import { Button } from "@/components/ui/button"
import { focusRing } from "@/lib/focus-ring"
import { cn } from "@/lib/utils"

const ChatList = dynamic(() => import("@/components/chat-list"), { ssr: false })

const subscribe = () => () => {}

const TOKEN_MS = 40
const matches = [chatMatch]

const guessedView = { first: chatCount - 7, end: chatCount }

interface ChatDemoProps {
  preview: React.ReactNode
  isLoaded: boolean
  onLoad: () => void
}

export function ChatDemo({ preview, isLoaded, onLoad }: ChatDemoProps) {
  const isHydrating = React.useSyncExternalStore(
    subscribe,
    () => false,
    () => true,
  )
  const [isPageLoad] = React.useState(isHydrating)
  const [viewport, setViewport] = React.useState<HTMLElement | null>(null)
  const [hasList, setHasList] = React.useState(false)
  const [isOn, setIsOn] = React.useState(true)
  const [view, setView] = React.useState<ChatView | null>(null)
  const [hasRevealed, setHasRevealed] = React.useState(false)
  const { messages, isStreaming, start, stop } = useSampleReply()
  const list = React.useRef<ChatListHandle>(null)
  const hasBrowsed = React.useRef(false)

  const count = messages.length
  const isAtEnd = !view || view.isAtEnd

  function onBrowse() {
    if (hasList) hasBrowsed.current = true
    setHasRevealed(false)
  }

  function onKeyDown(event: React.KeyboardEvent) {
    const { key, ctrlKey, metaKey, altKey, shiftKey } = event
    if (key === "Tab" || ctrlKey || metaKey) return
    onBrowse()
    if (altKey || shiftKey || (key !== "Home" && key !== "End")) return
    // Rows measured on the way stop the browser's own smooth scroll.
    event.preventDefault()
    if (key === "Home") list.current?.scrollToRow(0)
    else list.current?.scrollToEnd()
  }

  return (
    <DemoPane
      title="Sample AI chat"
      unit="messages"
      count={count}
      matches={matches}
      view={view}
      firstView={isPageLoad ? guessedView : undefined}
      hasRevealed={hasRevealed}
      isOn={isOn}
      onSwitch={(next) => {
        onBrowse()
        setIsOn(next)
      }}
      onPick={(row) => {
        onBrowse()
        if (row >= count - count / STRIP_CELLS) list.current?.scrollToEnd()
        else list.current?.scrollToRow(row)
      }}
      actions={
        <>
          {!isAtEnd && (
            <Button
              variant="ghost"
              size="sm"
              className={cn("pointer-coarse:h-11", focusRing)}
              onClick={() => {
                onBrowse()
                list.current?.scrollToEnd()
                viewport?.focus({ preventScroll: true })
              }}
            >
              Latest
              <ArrowDown aria-hidden />
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            className={cn("pointer-coarse:h-11", focusRing)}
            onClick={isStreaming ? stop : start}
          >
            {isStreaming ? (
              <>
                <Square className="fill-current" aria-hidden />
                Stop
              </>
            ) : (
              "Stream a sample reply"
            )}
          </Button>
        </>
      }
    >
      <div className="min-h-0 flex-1 overflow-clip">
        <div
          ref={setViewport}
          role="feed"
          tabIndex={0}
          aria-label="Messages"
          aria-busy={isStreaming || !isLoaded}
          onWheel={onBrowse}
          onPointerDown={onBrowse}
          onKeyDown={onKeyDown}
          className="relative h-full overflow-y-scroll overscroll-contain text-[15px] leading-6 outline-none [overflow-anchor:none] [scrollbar-width:thin] focus-visible:inset-ring-2 focus-visible:inset-ring-ring"
        >
          {!hasList && preview}
          {!isLoaded && <LoadHold />}
          {viewport && (
            // Each side starts at the newest message, away from the match.
            <ChatList
              key={String(isOn)}
              messages={messages}
              hasLayer={isOn}
              viewport={viewport}
              handleRef={list}
              onMount={() => setHasList(true)}
              onView={(next) => {
                onLoad()
                const isStillOpening =
                  !view && !next.isAtEnd && !hasBrowsed.current
                if (isStillOpening) return
                setView((old) => (isSameView(old, next) ? old : next))
              }}
              onReveal={() => {
                hasBrowsed.current = true
                setHasRevealed(true)
              }}
            />
          )}
        </div>
      </div>
    </DemoPane>
  )
}

function isSameView(old: ChatView | null, next: ChatView) {
  return (
    old?.first === next.first &&
    old.end === next.end &&
    old.isAtEnd === next.isAtEnd
  )
}

function useSampleReply() {
  const [messages, setMessages] = React.useState(createMessages)
  const [isStreaming, setIsStreaming] = React.useState(false)
  const timer = React.useRef<number>(undefined)

  React.useEffect(() => () => window.clearInterval(timer.current), [])

  function stop() {
    window.clearInterval(timer.current)
    setIsStreaming(false)
  }

  function start() {
    const [ask, reply] = getStreamed((messages.length - chatCount) / 2)
    // List markers and bold text arrive whole, so no raw Markdown shows.
    const words = reply.match(/\s*(?:(?:-|\d\.) )?(?:\*\*[^*]+\*\*|\S+)/g)!
    const [question, answer] = toMessages([ask, words[0]], messages.length)
    const before = [...messages, question]
    let said = 1
    setMessages([...before, answer])
    setIsStreaming(true)
    timer.current = window.setInterval(() => {
      said++
      const text = words.slice(0, said).join("")
      setMessages([...before, { ...answer, text }])
      if (said >= words.length) stop()
    }, TOKEN_MS)
  }

  return { messages, isStreaming, start, stop }
}
