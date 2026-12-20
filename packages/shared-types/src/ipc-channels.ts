// Kept free of runtime dependencies so sandboxed preload scripts can import it cheaply.
/** IPC channel names. Every invoke handler validates its payload in the main process. */
export const IPC = {
  appGetInfo: 'app:get-info',
  appQuit: 'app:quit',
  appOpenDataFolder: 'app:open-data-folder',
  appNavigate: 'app:navigate',
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  settingsChanged: 'settings:changed',
  petsList: 'pets:list',
  petsActivate: 'pets:activate',
  petsChanged: 'pets:changed',
  placementGet: 'placement:get',
  placementUpdate: 'placement:update',
  placementReset: 'placement:reset',
  placementChanged: 'placement:changed',
  displaysList: 'displays:list',
  overlayInit: 'overlay:init',
  overlayUpdate: 'overlay:update',
  overlayHover: 'overlay:hover',
  overlayDragStart: 'overlay:drag-start',
  overlayDragEnd: 'overlay:drag-end',
  overlayContextMenu: 'overlay:context-menu',
  overlayWheelResize: 'overlay:wheel-resize',
  overlayPetted: 'overlay:petted',
  overlayPoke: 'overlay:poke',
  overlayReady: 'overlay:ready',
} as const

/** Channels added for personalised pets (milestone 1B onwards). */
export const IPC_PETS = {
  petGet: 'pet:get',
  petCreate: 'pet:create',
  petUpdateProfile: 'pet:update-profile',
  petUpdateBehavior: 'pet:update-behavior',
  petDelete: 'pet:delete',
  petDuplicate: 'pet:duplicate',
  soundImport: 'pet:sound-import',
  soundAssign: 'pet:sound-assign',
  petSetActive: 'pet:set-active',
  petSetHidden: 'pet:set-hidden',
  petSetMainPose: 'pet:set-main-pose',
  petSetProfilePose: 'pet:set-profile-pose',
  petAssignBehavior: 'pet:assign-behavior',
  filesPick: 'files:pick',
  mediaAddPhotos: 'media:add-photos',
  poseEdit: 'pose:edit',
  poseSaveMask: 'pose:save-mask',
  poseResetMask: 'pose:reset-mask',
  poseCrop: 'pose:crop',
  poseRetry: 'pose:retry',
  poseReplace: 'pose:replace',
  poseDelete: 'pose:delete',
  poseUpdate: 'pose:update',
  jobsList: 'jobs:list',
  jobsCancel: 'jobs:cancel',
  jobsChanged: 'jobs:changed',
  engineStatus: 'engine:status',
  petChanged: 'pet:changed',
  mediaAddVideos: 'media:add-videos',
  mediaDelete: 'media:delete',
  animFromVideo: 'anim:from-video',
  animImport: 'anim:import',
  animImportFrames: 'anim:import-frames',
  animUpdate: 'anim:update',
  animRetry: 'anim:retry',
  animDelete: 'anim:delete',
  petPreviewBehavior: 'pet:preview-behavior',
  petActivity: 'pet:activity',
} as const

/** Live wallpapers: the app page's requests, and the wallpaper page's own channels. */
export const IPC_WALLPAPER = {
  status: 'wallpaper:status',
  statusChanged: 'wallpaper:status-changed',
  list: 'wallpaper:list',
  create: 'wallpaper:create',
  importFile: 'wallpaper:import-file',
  update: 'wallpaper:update',
  delete: 'wallpaper:delete',
  assign: 'wallpaper:assign',
  setEnabled: 'wallpaper:set-enabled',
  preview: 'wallpaper:preview',
  setWindowsWallpaper: 'wallpaper:set-windows-wallpaper',
  restoreOriginal: 'wallpaper:restore-original',
  activity: 'wallpaper:activity',
  // the wallpaper page
  pageInit: 'wallpaper-page:init',
  pageReady: 'wallpaper-page:ready',
  pageHover: 'wallpaper-page:hover',
  pagePetted: 'wallpaper-page:petted',
  pagePoke: 'wallpaper-page:poke',
  pageUpdate: 'wallpaper-page:update',
} as const

/** Reminders, tasks and the focus timer (app page), and the speech-bubble window's channels. */
export const IPC_ACTIVITIES = {
  status: 'activities:status',
  changed: 'activities:changed',
  reminderCreate: 'activities:reminder-create',
  reminderUpdate: 'activities:reminder-update',
  reminderDelete: 'activities:reminder-delete',
  taskCreate: 'activities:task-create',
  taskUpdate: 'activities:task-update',
  taskDelete: 'activities:task-delete',
  taskClearDone: 'activities:task-clear-done',
  pomodoro: 'activities:pomodoro',
  setFocus: 'activities:set-focus',
  bubbleAct: 'activities:bubble-act',
  careGet: 'activities:care-get',
  careAct: 'activities:care-act',
  careChanged: 'activities:care-changed',
  testBubble: 'activities:test-bubble',
  // the bubble window
  pageReady: 'bubble:ready',
  pageShow: 'bubble:show',
  pageAct: 'bubble:act',
  pageResize: 'bubble:resize',
} as const

/** The optional AI companion chat (app page only). */
export const IPC_COMPANION = {
  status: 'companion:status',
  setKey: 'companion:set-key',
  deleteKey: 'companion:delete-key',
  setConsent: 'companion:set-consent',
  test: 'companion:test',
  history: 'companion:history',
  send: 'companion:send',
  cancel: 'companion:cancel',
  clearHistory: 'companion:clear-history',
  memoryList: 'companion:memory-list',
  memoryAdd: 'companion:memory-add',
  memoryDelete: 'companion:memory-delete',
  memoryClear: 'companion:memory-clear',
} as const

/** Optional AI animation generation with ComfyUI on this computer (app page only). */
export const IPC_SUPPORT = {
  usage: 'support:usage',
  diagnostics: 'support:diagnostics',
  saveDiagnostics: 'support:save-diagnostics',
} as const

export const IPC_HISTORY = {
  query: 'history:query',
  clear: 'history:clear',
} as const

export const IPC_SPEECH = {
  status: 'speech:status',
  download: 'speech:download',
  cancelDownload: 'speech:cancel-download',
  remove: 'speech:remove',
  /** Allow one microphone request in the next few seconds (push-to-talk pressed). */
  arm: 'speech:arm',
  transcribe: 'speech:transcribe',
  changed: 'speech:changed',
} as const

export const IPC_BACKUP = {
  status: 'backup:status',
  exportPet: 'backup:export-pet',
  importPet: 'backup:import-pet',
  importPending: 'backup:import-pending',
  create: 'backup:create',
  chooseRestore: 'backup:choose-restore',
  confirmRestore: 'backup:confirm-restore',
  cancelRestore: 'backup:cancel-restore',
} as const

export const IPC_GENERATION = {
  check: 'generation:check',
  hardware: 'generation:hardware',
  workflow: 'generation:workflow',
  chooseWorkflow: 'generation:choose-workflow',
  removeWorkflow: 'generation:remove-workflow',
  start: 'generation:start',
  cancel: 'generation:cancel',
  status: 'generation:status',
  changed: 'generation:changed',
} as const
