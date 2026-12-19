import { createAppSearch, createLocalSource } from "find-layer/search"

const source = createLocalSource({ count: 1, getText: () => "Tyrell" })
const search = createAppSearch({ source, scrollToRow() {} })
await search.find("tyrell")
await search.next()
search.destroy()
