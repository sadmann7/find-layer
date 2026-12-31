// A page whose own CSS gives every [hidden] element display: none.
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { engines } from "./engines.ts"
import { serve } from "../../bench/lib.ts"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

const resets = {
  plain: "[hidden] { display: none }",
  important: "body [hidden] { display: none !important }",
  layered: "@layer base { [hidden] { display: none !important } }",
}

for (const [name, type] of engines) {
  test(name, async (context) => {
    const browser = await type.launch()
    context.after(() => browser.close())
    for (const shape of ["fixed", "heights", "nested", "chat"])
      for (const [reset, css] of Object.entries(resets))
        await context.test(
          `find reaches a hidden row in a ${shape} list with a ${reset} reset`,
          async () => {
            const page = await browser.newPage()
            const query = new URLSearchParams({ shape, reset: css })
            await page.goto(
              `${base}test/unit/hidden-reset.html?${query}#:~:text=zebracrossing`,
            )
            await page.waitForFunction(
              () => {
                const { scrollTop, clientHeight } =
                  document.getElementById("scroller")!
                return (
                  scrollTop <= 200 * 20 && scrollTop + clientHeight >= 201 * 20
                )
              },
              undefined,
              { timeout: 5000 },
            )
            await page.close()
          },
        )

    for (const root of ["style", "adopted"])
      for (const shape of ["heights", "nested", "chat"])
        await context.test(
          `a layered reset in a shadow root's ${root} sheet leaves a ${shape} list's rows findable`,
          async () => {
            const page = await browser.newPage()
            const query = new URLSearchParams({
              shape,
              root,
              reset: resets.layered,
            })
            await page.goto(`${base}test/unit/hidden-reset.html?${query}`)
            const { displays, left } = await page.evaluate(() => {
              const { layer, options, createTextLayer } = window as any
              const root = options.container.getRootNode() as ShadowRoot
              const hidden = () =>
                Array.from(
                  root.querySelectorAll(".fl-layer [hidden]"),
                  (el) => getComputedStyle(el).display,
                )
              const displays = [hidden()]
              const container = options.container.cloneNode() as HTMLElement
              options.container.after(container)
              const second = createTextLayer({ ...options, container })
              displays.push(hidden())
              container.remove()
              layer.destroy()
              options.container.after(container)
              displays.push(hidden())
              second.destroy()
              return {
                displays: displays.map((all) => [
                  all.length > 0,
                  ...new Set(all),
                ]),
                left: root.querySelectorAll("#find-layer-order").length,
              }
            })
            const isRooted = name === "firefox" && shape === "heights"
            const each = isRooted ? [false] : [true, "block"]
            assert.deepEqual(displays, [each, each, each])
            assert.equal(left, 0)
            await page.close()
          },
        )

    await context.test(
      "a shadow root without a reset gets no style of its own",
      async () => {
        const page = await browser.newPage()
        const query = new URLSearchParams({
          shape: "nested",
          root: "adopted",
          reset: "",
        })
        await page.goto(`${base}test/unit/hidden-reset.html?${query}`)
        const styles = await page.evaluate(
          () =>
            (window as any).options.container
              .getRootNode()
              .querySelectorAll("style").length,
        )
        assert.equal(styles, 0)
        await page.close()
      },
    )

    await context.test(
      "a copy can still leave out a hidden block",
      async () => {
        const page = await browser.newPage()
        const query = new URLSearchParams({ shape: "heights", reset: "" })
        await page.goto(`${base}test/unit/hidden-reset.html?${query}`)
        const displays = await page.evaluate(() => {
          const block = document.createElement("div")
          block.setAttribute("hidden", "until-found")
          document.querySelector(".fl-layer")!.append(block)
          const { display } = getComputedStyle(block)
          block.style.setProperty("display", "none", "important")
          return [display, getComputedStyle(block).display]
        })
        assert.deepEqual(displays, ["block", "none"])
        await page.close()
      },
    )

    // Firefox keeps the rows of most lists in shadow roots, out of a reset's reach.
    for (const shape of ["nested", "chat"])
      await context.test(
        `a ${shape} list warns when its hidden rows can't be found`,
        async () => {
          for (const reset of ["", resets.important]) {
            const page = await browser.newPage()
            await page.clock.install()
            await page.addInitScript("globalThis.process = { env: {} }")
            const warnings: string[] = []
            page.on("console", (message) => warnings.push(message.text()))
            const query = new URLSearchParams({ shape, reset, unstyled: "" })
            await page.goto(`${base}test/unit/hidden-reset.html?${query}`)
            await page.clock.runFor(1000)
            const count = warnings.filter((text) =>
              text.includes("hidden rows display: none"),
            ).length
            assert.equal(count, reset ? 1 : 0)
            await page.close()
          }
        },
      )
  })
}
