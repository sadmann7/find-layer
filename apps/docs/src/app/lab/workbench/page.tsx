import * as React from "react"
import type { Metadata } from "next"
import { Workbench } from "./workbench"
import "../_components/demo.css"

export const metadata: Metadata = { robots: { index: false } }

export default function Page() {
  return <Workbench />
}
