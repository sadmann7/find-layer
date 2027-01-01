---
"find-layer": patch
---

On iPhone, TanStack Virtual lists go back to their own scroll correction as soon as a jump from Find ends or is stopped. Before, touching the list mid-jump could make a later row that grew, such as a streaming message, move the list once.
