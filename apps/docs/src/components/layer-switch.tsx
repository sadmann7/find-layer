import { Switch } from "@/components/ui/switch"
import { focusRing } from "@/lib/focus-ring"
import { cn } from "@/lib/utils"

interface LayerSwitchProps {
  isOn: boolean
  onSwitch: (isOn: boolean) => void
}

export function LayerSwitch({ isOn, onSwitch }: LayerSwitchProps) {
  return (
    <label className="flex h-9 shrink-0 cursor-pointer items-center gap-2.5 text-sm font-medium pointer-coarse:h-11">
      <span translate="no">find-layer</span>
      <Switch
        className={cn(
          focusRing,
          "focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        )}
        checked={isOn}
        onCheckedChange={onSwitch}
      />
    </label>
  )
}
