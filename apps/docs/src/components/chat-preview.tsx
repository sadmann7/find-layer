import { marked } from "marked"
import { createMessages } from "@/components/chat-data"
import { chatColumn, ChatMessage } from "@/components/chat-message"
import { cn } from "@/lib/utils"

// Fills a chat pane of about 2,600px.
const PREVIEW_COUNT = 20

export function ChatPreview() {
  return (
    <div
      data-chat-preview
      className="absolute inset-0 flex flex-col justify-end overflow-hidden"
    >
      <div className={cn(chatColumn, "shrink-0 pb-2.5")}>
        {createMessages()
          .slice(-PREVIEW_COUNT)
          .map(({ id, isMine, text }) => (
            <ChatMessage
              key={id}
              isMine={isMine}
              text={text}
              html={isMine ? "" : marked.parse(text, { async: false })}
            />
          ))}
      </div>
    </div>
  )
}
