import { MonitorPlay } from 'lucide-react'
import { BEHAVIORS, BEHAVIOR_LABELS, type Behavior, type BehaviorAssignment, type PetDetail } from '@mypet/shared-types'
import { useApp } from '../state'
import { Button, inputClass } from '../ui'

const api = window.mypet

const encode = (a: BehaviorAssignment | undefined): string => (a ? `${a.kind}:${a.id}` : '')

function decode(v: string): BehaviorAssignment | null {
  const [kind, id] = v.split(':')
  return (kind === 'pose' || kind === 'animation') && id ? { kind, id } : null
}

/**
 * Which of the pet's own photos or animations it uses for each behaviour. Only this pet's
 * artwork is offered: another animal's animation is never used as a stand-in.
 */
export function BehaviorTable({ pet }: { pet: PetDetail }) {
  const { guard, toast } = useApp()
  const poses = pet.poses.filter((p) => p.status === 'ready')
  const anims = pet.animations.filter((a) => a.status === 'ready')
  const approved = anims.filter((a) => a.approved)

  const assign = (b: Behavior, value: string): void => {
    void guard(() => api.assignBehavior(pet.id, b, decode(value)))
  }
  const preview = async (b: Behavior): Promise<void> => {
    const ok = await guard(async () => {
      await api.previewBehavior(pet.id, b)
      return true
    })
    if (ok) toast('info', `Showing ${BEHAVIOR_LABELS[b].toLowerCase()} on your desktop for a few seconds.`)
  }

  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <table className="w-full text-sm">
        <thead className="bg-soft text-left text-xs text-muted">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">
              Behaviour
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Shown with
            </th>
            <th scope="col" className="w-0 px-3 py-2">
              <span className="sr-only">Preview</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {BEHAVIORS.map((b) => {
            const current = pet.behaviors[b]
            const anim = current?.kind === 'animation' ? anims.find((a) => a.id === current.id) : undefined
            const labelled = !current ? poses.find((p) => p.label === b) : undefined
            return (
              <tr key={b} className="border-t border-line" data-testid={`behavior-${b}`}>
                <th scope="row" className="px-3 py-2 text-left font-medium">
                  {BEHAVIOR_LABELS[b]}
                </th>
                <td className="px-3 py-2">
                  <select
                    aria-label={`Artwork for ${BEHAVIOR_LABELS[b]}`}
                    className={`${inputClass} py-1.5`}
                    value={encode(current)}
                    onChange={(e) => assign(b, e.target.value)}
                  >
                    <option value="">
                      {labelled ? `Photo labelled ${BEHAVIOR_LABELS[b].toLowerCase()}` : b === 'idle' ? 'Main photo' : 'Not set'}
                    </option>
                    {poses.length > 0 && (
                      <optgroup label="Photos">
                        {poses.map((p, i) => (
                          <option key={p.id} value={`pose:${p.id}`}>
                            {p.label ? `Photo: ${BEHAVIOR_LABELS[p.label]}` : `Photo ${i + 1}${p.originalName ? ` (${p.originalName})` : ''}`}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {approved.length > 0 && (
                      <optgroup label="Animations">
                        {approved.map((a) => (
                          <option key={a.id} value={`animation:${a.id}`}>
                            {a.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {anim && !anim.approved && <option value={`animation:${anim.id}`}>{anim.name} (not approved, not used)</option>}
                  </select>
                </td>
                <td className="px-3 py-2">
                  <Button
                    variant="ghost"
                    className="px-2.5 py-1.5 text-xs whitespace-nowrap"
                    disabled={!pet.isActive || pet.isHidden || (!current && !labelled && b !== 'idle')}
                    title={!pet.isActive ? 'Put your pet on the desktop to preview' : undefined}
                    onClick={() => void preview(b)}
                  >
                    <MonitorPlay size={14} aria-hidden="true" />
                    Preview
                  </Button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
