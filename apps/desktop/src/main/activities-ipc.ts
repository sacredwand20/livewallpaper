import { ipcMain, type WebContents } from 'electron'
import { z } from 'zod'
import {
  BooleanSchema,
  CARE_ACTIONS,
  type CareAction,
  type PetCare,
  BubbleActSchema,
  IPC_ACTIVITIES as A,
  POMODORO_ACTIONS,
  ReminderCreateSchema,
  ReminderPatchSchema,
  TaskCreateSchema,
  TaskPatchSchema,
  UuidSchema,
} from '@mypet/shared-types'
import { trusted } from './ipc'
import type { ActivityService } from './services/activity-service'
import type { BubbleWindow } from './windows/bubble-window'

/**
 * Reminders, tasks and the focus timer for the app page (every argument validated), and the
 * speech-bubble window, which may only answer the bubble it is showing.
 */
export interface CareHandlers {
  get(petId: string): PetCare | null
  act(petId: string, action: CareAction): PetCare | null
}

export function registerActivitiesIpc(svc: ActivityService, bubble: BubbleWindow, care: CareHandlers, isAppWindow: (wc: WebContents) => boolean): void {
  const handle = <T>(channel: string, fn: (...args: unknown[]) => T): void => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!trusted(event, 'app', isAppWindow)) throw new Error('Request refused.')
      return fn(...args)
    })
  }
  handle(A.status, () => svc.status())
  handle(A.reminderCreate, (input) => svc.createReminder(ReminderCreateSchema.parse(input)))
  handle(A.reminderUpdate, (id, patch) => svc.updateReminder(UuidSchema.parse(id), ReminderPatchSchema.parse(patch)))
  handle(A.reminderDelete, (id) => svc.deleteReminder(UuidSchema.parse(id)))
  handle(A.taskCreate, (input) => svc.createTask(TaskCreateSchema.parse(input)))
  handle(A.taskUpdate, (id, patch) => svc.updateTask(UuidSchema.parse(id), TaskPatchSchema.parse(patch)))
  handle(A.taskDelete, (id) => svc.deleteTask(UuidSchema.parse(id)))
  handle(A.taskClearDone, () => svc.clearDoneTasks())
  handle(A.pomodoro, (action) => {
    svc.pomodoro(z.enum(POMODORO_ACTIONS).parse(action))
    return svc.status()
  })
  handle(A.setFocus, (on) => {
    svc.setFocus(BooleanSchema.parse(on))
    return svc.status()
  })
  handle(A.bubbleAct, (input) => {
    const { id, action } = BubbleActSchema.parse(input)
    svc.act(id, action)
  })
  handle(A.testBubble, () => svc.test())
  handle(A.careGet, (petId) => care.get(UuidSchema.parse(petId)))
  handle(A.careAct, (petId, action) => care.act(UuidSchema.parse(petId), z.enum(CARE_ACTIONS).parse(action)))

  // ---- the bubble window ----
  const fromBubble = (event: Electron.IpcMainEvent): boolean => trusted(event, 'bubble', (wc) => bubble.isBubbleWindow(wc))
  ipcMain.on(A.pageReady, (event) => {
    if (fromBubble(event)) bubble.handleReady()
  })
  ipcMain.on(A.pageResize, (event, height) => {
    const h = z.number().finite().safeParse(height)
    if (fromBubble(event) && h.success) bubble.handleResize(h.data)
  })
  ipcMain.on(A.pageAct, (event, input) => {
    const parsed = BubbleActSchema.safeParse(input)
    // Only the bubble on screen can be answered from the bubble window.
    if (!fromBubble(event) || !parsed.success || bubble.showing?.id !== parsed.data.id) return
    try {
      svc.act(parsed.data.id, parsed.data.action)
    } catch {
      // A choice the bubble doesn't offer: ignore.
    }
  })
}
