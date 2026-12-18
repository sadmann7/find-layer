import { commentStyle, noLowValueComments } from "./comment-style.ts"

export default {
  meta: { name: "find-layer" },
  rules: {
    "comment-style": commentStyle,
    "no-low-value-comments": noLowValueComments,
  },
}
