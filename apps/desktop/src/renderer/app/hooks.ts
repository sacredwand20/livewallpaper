import { useCallback, useEffect, useState } from 'react'
import type { JobInfo, PetDetail } from '@mypet/shared-types'
import { friendlyError, useApp } from './state'

const api = window.mypet

/** Live details of one pet, reloaded whenever the main process says it changed. */
export function usePet(petId: string | undefined): { pet: PetDetail | null; error: string | null; reload: () => Promise<void> } {
  const [pet, setPet] = useState<PetDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(async () => {
    if (!petId) return
    try {
      setPet(await api.getPet(petId))
      setError(null)
    } catch (err) {
      setError(friendlyError(err))
    }
  }, [petId])
  useEffect(() => {
    setPet(null)
    void reload()
    if (!petId) return
    return api.onPetChanged((id) => {
      if (id === petId) void reload()
    })
  }, [petId, reload])
  return { pet, error, reload }
}

/** The latest job for a pose or animation, if any. */
export function useJobFor(targetId: string | null | undefined): JobInfo | undefined {
  const { jobs } = useApp()
  if (!targetId) return undefined
  for (let i = jobs.length - 1; i >= 0; i--) if (jobs[i]?.targetId === targetId) return jobs[i]
  return undefined
}

/** Load an image URL into an ImageBitmap (for canvas editing). */
export async function loadBitmap(url: string): Promise<ImageBitmap> {
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error('Could not load the image.')
  return createImageBitmap(await res.blob())
}
