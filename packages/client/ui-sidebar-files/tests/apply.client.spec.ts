/**
 * The plugin's registrations, and their removal when the plugin goes.
 *
 * The registry is real, because "registered" means what it says a type is; the
 * slot, locale, and Remote faces are recorders, because what matters here is
 * what was handed to them — the navigator and toggle Factories,
 * and the page body under the type's id, all over one store and one face per
 * store instance — and that every registration is gone after dispose, which is
 * what makes a reload safe.
 */
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ShortcutCommand } from '@deepseek-ai/dsh-client-shortcuts/client'
import { SidebarRightTabRegistry } from '@deepseek-ai/dsh-client-ui-sidebar-right/src/client/tab-registry.ts'
import type { PaneId, TabId } from '@deepseek-ai/dsh-client-ui-dockkit/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { FILES_ID, FILES_KIND } from '../src/client/definition.tsx'
import type { FilesInjected } from '../src/client/face.ts'
import type { EditorInjected } from '../src/client/EditorBody.tsx'
import { apply, inject } from '../src/client/index.ts'
import { apply as hostApply } from '../src/index.ts'
import { FileTree } from '../src/client/FileTree.tsx'
import { QuickOpen } from '../src/client/QuickOpen.tsx'
import type { QuickOpenInjected } from '../src/client/QuickOpen.tsx'
import { FilesNavigator } from '../src/client/FilesNavigator.tsx'
import { FilesBody } from '../src/client/FilesBody.tsx'
import { FilesTitle } from '../src/client/FilesTitle.tsx'
import { NavigatorToggle } from '../src/client/NavigatorToggle.tsx'
import { GIT_DIFF_ID, GIT_ID, SourceControlDiffBody, SourceControlDiffTitle, SourceControlPage, SourceControlTitle } from '../src/client/SourceControlBody.tsx'
import { EDITOR_ID, EditFileAction, EditorBody, EditorTitle } from '../src/client/EditorBody.tsx'
import { SessionFacts } from '../src/client/SessionFacts.tsx'
import type { SessionFactsInjected } from '../src/client/SessionFacts.tsx'
import { en, ja, zh, es, fr, de, ru, pt } from '../src/client/locales.ts'
import type { createFilesStore } from '../src/client/store.ts'

interface Recorded {
  name: string
  key: string
  scope: string
  locale: string
  store: ReturnType<typeof createFilesStore> | undefined
  inject: ((sessionId: SessionId, actions: object) => object) | undefined
  component: unknown
}

const SESSION = 'files-session' as SessionId
const HOME = '/Users/tester'
const PANE = 'pane-1' as PaneId

async function boot() {
  const ctx = new Context()
  ctx.provide('contextMenus', { open: vi.fn() } as never)
  ctx.provide('sessions', { list: createSnapshotStore({ ids: [], byId: {}, phase: 'ready' }) } as never)
  const tabs = new SidebarRightTabRegistry(ctx)
  const registered: Recorded[] = []
  const slots = {
    inject: vi.fn((_name: string, register: () => () => void) => register()),
    register: vi.fn((options: Omit<Recorded, 'component'>, component: unknown) => {
      const entry: Recorded = { ...options, component }
      registered.push(entry)
      return () => { registered.splice(registered.indexOf(entry), 1) }
    }),
    registerFactory: vi.fn((options: Omit<Recorded, 'component'>, component: unknown) => {
      const entry: Recorded = { ...options, component }
      registered.push(entry)
      return () => { registered.splice(registered.indexOf(entry), 1) }
    }),
  }
  const dictionaries = new Map<string, unknown>()
  const locale = {
    // Copy is the dictionary's contract; the key stands in for the translation.
    bind: vi.fn(() => (key: string) => key),
    register: vi.fn((ns: string, dicts: unknown) => {
      dictionaries.set(ns, dicts)
      return () => { dictionaries.delete(ns) }
    }),
  }
  const workspaceFiles = { list: vi.fn(), search: vi.fn(), stat: vi.fn() }
  const gitPanel = { status: vi.fn(), diff: vi.fn(), stage: vi.fn(), unstage: vi.fn() }
  const navigation = createSnapshotStore({ address: 'sidebar://files', params: undefined, revision: 0 })
  const source = {
    getSnapshot: () => navigation.getSnapshot(),
    subscribe: vi.fn((listener: () => void) => vi.fn(navigation.subscribe(listener))),
  }
  const openTabs = createSnapshotStore<readonly { sessionId: SessionId; tabId: string; kind: string; contentId: string }[]>([])
  const mounted = createSnapshotStore<SessionId | undefined>(undefined)
  const sidebar = {
    tabDomain: { occurrence: vi.fn(() => ({ navigation: source })) },
    commandTarget: vi.fn(), openTabFromTarget: vi.fn(),
    isExpanded: vi.fn(() => true), toggleExpanded: vi.fn(),
    openTabs, mounted, active: vi.fn(() => undefined),
    activeFile: createSnapshotStore<{ sessionId: SessionId; address: string; path: string } | undefined>(undefined),
    close: vi.fn(), focus: vi.fn(), openResource: vi.fn(),
    openTabIn: vi.fn(), openResourceIn: vi.fn(),
  }
  const commands: ShortcutCommand[] = []
  ctx.provide('shortcuts', { register: (command: ShortcutCommand) => {
    commands.push(command)
    return () => { commands.splice(commands.indexOf(command), 1) }
  } } as never)
  // The frame's file-dock side reaches the navigator through the layout service.
  ctx.provide('layout', { editorSide: createSnapshotStore<'left' | 'right'>('right') } as never)
  ctx.provide('sidebarRight', sidebar as never)
  ctx.provide('sidebarRightTabs', tabs as never)
  ctx.provide('theme', {
    getTheme: () => ({
      preference: 'light', fontSizes: { text: 14, code: 12, terminal: 13 }, fontFamilies: { text: '', code: '', terminal: '' },
      active: { id: 'light', colorScheme: 'light', tokens: {} }, themes: [], revision: 0,
    }),
  } as never)
  ctx.provide('slots', slots as never)
  ctx.provide('locale', locale as never)
  ctx.provide('remote', { workspaceFiles, gitPanel, $host: { home: HOME, isLoopback: true } } as never)
  ctx.provide('remote.workspaceFiles', workspaceFiles as never)
  ctx.provide('remote.gitPanel', gitPanel as never)
  // The account plugin owns balance presentation; the status line only renders it.
  const accountDisplay: { displayName: string | undefined; balanceText: string | undefined } = {
    displayName: 'User', balanceText: '¥2.33',
  }
  const accountListeners = new Set<() => void>()
  ctx.provide('accountUi', {
    getSnapshot: () => ({ view: undefined, failed: false, ...accountDisplay }),
    subscribe: (listener: () => void) => {
      accountListeners.add(listener)
      return () => { accountListeners.delete(listener) }
    },
    clientMetadata: () => ({ version: '0.0.0-test', locale: 'en', timezone: 'UTC' }),
  } as never)
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber.await()
  return {
    ctx, tabs, registered, dictionaries, fiber, sidebar, commands, slots, navigation, source, workspaceFiles,
    setAccount(next: Partial<typeof accountDisplay>) {
      Object.assign(accountDisplay, next)
      for (const listener of [...accountListeners]) listener()
    },
  }
}

/** Run the files command for one target. */
function run(h: Awaited<ReturnType<typeof boot>>, target: object): void {
  h.sidebar.commandTarget.mockReturnValue(target)
  const result = h.commands[0]!.resolve({ region: 'page', modal: null, target: null })
  if (result.status !== 'handled') throw new Error('Expected files command to be available')
  result.run()
}

describe('ui-sidebar-files apply', () => {
  it('renders the account plugin display facts in the editor status hooks unchanged', async () => {
    const h = await boot()
    try {
      const page = h.registered.find(entry => entry.name === 'sidebar.right.pane.tab' && entry.key === EDITOR_ID)!
      const face = page.inject!(SESSION, {}) as EditorInjected
      expect(face.hooks.accountName.getSnapshot()).toBe('User')
      expect(face.hooks.accountBalance.getSnapshot()).toBe('¥2.33')
      h.setAccount({ displayName: 'Other', balanceText: '¥1,234.56 <$0.01' })
      expect(face.hooks.accountName.getSnapshot()).toBe('Other')
      expect(face.hooks.accountBalance.getSnapshot()).toBe('¥1,234.56 <$0.01')
      expect(face.hooks.theme.getSnapshot().fontSizes.code).toBe(12)
      face.rememberViewState('notes.md', { scrollTop: 500 })
      expect(face.viewStateFor('notes.md')).toEqual({ scrollTop: 500 })
      // The key includes the Session, so another Session's identical path is a different file.
      const other = page.inject!('other' as SessionId, {}) as EditorInjected
      expect(other.viewStateFor('notes.md')).toBeUndefined()
    } finally { await h.fiber.dispose() }
  })

  it('feeds composer facts the account hooks and Sessions with an open editor', async () => {
    const h = await boot()
    try {
      const entry = h.registered.find(candidate => candidate.name === 'conversation.composer.facts')!
      const face = entry.inject!(SESSION, {}) as SessionFactsInjected
      expect(face.hooks.accountName.getSnapshot()).toBe('User')
      expect(face.hooks.accountBalance.getSnapshot()).toBe('¥2.33')
      expect(face.hooks.editorSessions.getSnapshot().has(SESSION)).toBe(false)
      h.sidebar.mounted.set(SESSION)
      h.sidebar.active.mockReturnValue({ kind: 'file-editor' } as never)
      h.sidebar.activeFile.set({ sessionId: SESSION, address: 'dsh-resource://file/session/x/a.ts', path: 'a.ts' })
      expect(face.hooks.editorSessions.getSnapshot().has(SESSION)).toBe(true)
      h.sidebar.active.mockReturnValue({ kind: 'document-preview' } as never)
      h.sidebar.activeFile.set({ sessionId: SESSION, address: 'dsh-resource://file/session/x/a.md', path: 'a.md' })
      expect(face.hooks.editorSessions.getSnapshot().has(SESSION)).toBe(false)
    } finally { await h.fiber.dispose() }
  })

  it('opens composer file references in the editor and non-text files in the preview', async () => {
    const h = await boot()
    try {
      h.ctx.emit('conversation/file-reference', { sessionId: SESSION, path: '/work/app/notes.md' })
      expect(h.sidebar.openTabIn).toHaveBeenCalledWith(SESSION, 'file-editor', { params: { path: 'dsh-resource://file/session/files-session//work/app/notes.md' } })
      h.ctx.emit('conversation/file-reference', { sessionId: SESSION, path: '/work/app/report.pdf' })
      expect(h.sidebar.openResourceIn).toHaveBeenCalledWith(SESSION, 'dsh-resource://file/session/files-session//work/app/report.pdf')
    } finally { await h.fiber.dispose() }
  })

  it('focuses the existing editor for the same absolute file instead of opening another tab', async () => {
    const h = await boot()
    try {
      const page = h.registered.find(entry => entry.name === 'sidebar.right.pane.tab' && entry.key === EDITOR_ID)!
      const editor = page.inject!(SESSION, {}) as EditorInjected
      editor.rememberPath('content-1', 'dsh-resource://file/session/files-session//work/app/notes.md')
      h.sidebar.openTabs.set([{ sessionId: SESSION, tabId: 'tab-1', kind: 'file-editor', contentId: 'content-1' }])
      h.ctx.emit('conversation/file-reference', { sessionId: SESSION, path: '/work/app/notes.md' })
      expect(h.sidebar.openTabIn).not.toHaveBeenCalled()
      expect(h.sidebar.focus).toHaveBeenCalledWith('tab-1')
    } finally { await h.fiber.dispose() }
  })

  it('holds Desktop open requests until a Session is on screen and releases the bridge', async () => {
    const listeners: ((paths: readonly string[]) => void)[] = []
    const unsubscribe = vi.fn()
    vi.stubGlobal('dshDesktop', {
      protocolVersion: 1,
      openFiles: { subscribe: (listener: (paths: readonly string[]) => void) => { listeners.push(listener); return unsubscribe } },
    })
    const h = await boot()
    try {
      listeners[0]!(['/work/app/notes.md', '/work/app/report.pdf'])
      expect(h.sidebar.openTabIn).not.toHaveBeenCalled()
      h.sidebar.mounted.set(SESSION)
      expect(h.sidebar.openTabIn).toHaveBeenCalledWith(SESSION, 'file-editor', { params: { path: 'dsh-resource://file/session/files-session//work/app/notes.md' } })
      expect(h.sidebar.openResourceIn).toHaveBeenCalledWith(SESSION, 'dsh-resource://file/session/files-session//work/app/report.pdf')
    } finally {
      await h.fiber.dispose()
      vi.unstubAllGlobals()
    }
    expect(unsubscribe).toHaveBeenCalledOnce()
  })

  it('opens files for the command target and refuses without a selected Session', async () => {
    const h = await boot()
    try {
      const input = { region: 'page', modal: null, target: null } as const
      expect(h.commands[0]!.resolve(input)).toEqual({ status: 'blocked', reason: 'shortcut.noSession' })
      expect(h.commands[0]!.label()).toBe('guide.title')
      const target = { sessionId: SESSION, paneId: PANE, host: 'float' }
      run(h, target)
      expect(h.sidebar.openTabFromTarget).toHaveBeenCalledWith('files', target)
    } finally { await h.fiber.dispose() }
    expect(h.commands).toEqual([])
  })

  it('closes the files page when it is already the active tab', async () => {
    const h = await boot()
    try {
      h.sidebar.commandTarget.mockReturnValue({ sessionId: SESSION, paneId: PANE, host: 'dock', tabId: 'files-page' })
      h.sidebar.active.mockReturnValue({ id: 'files-page', kind: 'files', contentId: 'sidebar://files', title: '文件' } as never)
      const result = h.commands[0]!.resolve({ region: 'page', modal: null, target: null })
      if (result.status !== 'handled') throw new Error('Expected files command to be available')
      result.run()
      expect(h.sidebar.close).toHaveBeenCalledWith('files-page')
      expect(h.sidebar.openTabFromTarget).not.toHaveBeenCalled()
    } finally { await h.fiber.dispose() }
  })

  it('shows and focuses the tree of the docked tab the face is placed beside, and elsewhere opens the page, whose tree always shows', async () => {
    const h = await boot()
    try {
      const page = h.registered.find(entry => entry.name === 'sidebar.right.pane.tab')!
      const instance = page.store!.create(SESSION)
      const face = page.inject!(SESSION, instance.actions) as FilesInjected
      const focus = vi.spyOn(face, 'focus')
      const tab = new AbortController()
      face.attach(PANE, 'tab-1' as TabId, tab.signal)
      // A tab with no navigator placed beside it, as when the Session has no working directory, leaves the command to the page.
      run(h, { sessionId: SESSION, paneId: PANE, host: 'dock', tabId: 'tab-1' })
      expect(h.sidebar.openTabFromTarget).toHaveBeenCalledTimes(1)
      expect(focus).not.toHaveBeenCalled()
      h.sidebar.openTabFromTarget.mockClear()
      face.placeBeside('tab-1' as TabId)
      h.sidebar.isExpanded.mockReturnValue(false)
      run(h, { sessionId: SESSION, paneId: PANE, host: 'dock', tabId: 'tab-1' })
      expect(h.sidebar.openTabFromTarget).not.toHaveBeenCalled()
      expect(h.sidebar.toggleExpanded).toHaveBeenCalledTimes(1)
      expect(focus.mock.calls).toEqual([[PANE]])
      expect(instance.getSnapshot().byPane[PANE]?.open).toBe(true)

      h.sidebar.isExpanded.mockReturnValue(true)
      // The navigator is already shown: the same shortcut hides it instead.
      run(h, { sessionId: SESSION, paneId: PANE, host: 'dock', tabId: 'tab-1' })
      expect(h.sidebar.toggleExpanded).toHaveBeenCalledTimes(1)
      expect(focus).toHaveBeenCalledTimes(1)
      expect(instance.getSnapshot().byPane[PANE]?.open).toBe(false)

      run(h, { sessionId: SESSION, paneId: PANE, host: 'dock', tabId: 'tab-1' })
      expect(focus).toHaveBeenCalledTimes(2)
      expect(instance.getSnapshot().byPane[PANE]?.open).toBe(true)

      // A tab without the navigator beside it, the page itself, a floating tab, or another Session goes through the page open,
      // which writes no shown choice: the page's tree always shows.
      for (const target of [
        { sessionId: SESSION, paneId: PANE, host: 'dock', tabId: 'tab-2' },
        { sessionId: SESSION, paneId: PANE, host: 'dock', tabId: undefined },
        { sessionId: SESSION, paneId: 'float-1', host: 'float', tabId: 'tab-1' },
        { sessionId: 'other' as SessionId, paneId: PANE, host: 'dock', tabId: 'tab-1' },
      ]) {
        run(h, target)
        expect(h.sidebar.openTabFromTarget).toHaveBeenLastCalledWith('files', target)
      }
      expect(focus).toHaveBeenCalledTimes(2)
    } finally { await h.fiber.dispose() }
  })

  it('finds a tab\'s face while any of its placements remains, and the latest face placed for the tab', async () => {
    const h = await boot()
    try {
      const page = h.registered.find(entry => entry.name === 'sidebar.right.pane.tab')!
      const instance = page.store!.create(SESSION)
      const face = page.inject!(SESSION, instance.actions) as FilesInjected
      const focus = vi.spyOn(face, 'focus')
      const target = { sessionId: SESSION, paneId: PANE, host: 'dock', tabId: 'tab-1' }
      face.attach(PANE, 'tab-1' as TabId, new AbortController().signal)
      // The tab's loading drawing and its loaded drawing each place the face; the first going leaves the second.
      const loading = face.placeBeside('tab-1' as TabId)
      const loaded = face.placeBeside('tab-1' as TabId)
      const sibling = face.placeBeside('tab-2' as TabId)
      loading()
      loading()
      // The pane's first drawing starts with the tree shown, so the command
      // hides it; the next press shows it again and takes the keyboard.
      run(h, target)
      expect(instance.getSnapshot().byPane[PANE]?.open).toBe(false)
      run(h, target)
      expect(focus).toHaveBeenCalledTimes(1)
      // Once the last placement goes, the command opens the page.
      loaded()
      run(h, target)
      expect(h.sidebar.openTabFromTarget).toHaveBeenLastCalledWith('files', target)
      expect(focus).toHaveBeenCalledTimes(1)
      sibling()
      run(h, { ...target, tabId: 'tab-2' })
      expect(h.sidebar.openTabFromTarget).toHaveBeenLastCalledWith('files', { ...target, tabId: 'tab-2' })
      // A newer instance for the Session placed beside the same tab takes it over, and the older face's release leaves it.
      const older = face.placeBeside('tab-1' as TabId)
      const next = page.store!.create(SESSION)
      const nextFace = page.inject!(SESSION, next.actions) as FilesInjected
      const nextFocus = vi.spyOn(nextFace, 'focus')
      nextFace.attach(PANE, 'tab-1' as TabId, new AbortController().signal)
      nextFace.placeBeside('tab-1' as TabId)
      // Hide the pane so this press focuses instead of toggling the default-shown tree.
      next.actions.shown(PANE, false)
      older()
      run(h, target)
      expect(nextFocus).toHaveBeenCalledWith(PANE)
      expect(focus).toHaveBeenCalledTimes(1)
    } finally { await h.fiber.dispose() }
  })

  it('serves every occurrence of one store instance with one face, and only instances its store minted', async () => {
    const h = await boot()
    try {
      const factory = h.registered.find(entry => entry.name === 'sidebar.files.navigator')!
      const page = h.registered.find(entry => entry.name === 'sidebar.right.pane.tab')!
      const one = factory.store!.create(SESSION)
      const two = factory.store!.create('other')
      expect(factory.inject!(SESSION, one.actions)).toBe(page.inject!(SESSION, one.actions))
      expect(factory.inject!('other' as SessionId, two.actions)).not.toBe(factory.inject!(SESSION, one.actions))
      expect(factory.store!.create(undefined).getSnapshot()).toEqual({ byPane: {} })
      expect(() => factory.inject!(SESSION, {})).toThrow('Session "files-session" has no files store instance')
    } finally { await h.fiber.dispose() }
  })
  it('releases navigation subscriptions when the tab closes or the files plugin unloads', async () => {
    const h = await boot()
    const factory = h.registered.find(entry => entry.name === 'sidebar.files.navigator')!
    const instance = factory.store!.create(SESSION)
    const face = factory.inject!(SESSION, instance.actions) as FilesInjected
    const first = new AbortController()
    const second = new AbortController()
    face.attach(PANE, 'first' as TabId, first.signal)
    face.attach(PANE, 'second' as TabId, second.signal)
    expect(h.sidebar.tabDomain.occurrence.mock.calls).toEqual([[SESSION, { id: 'first' }], [SESSION, { id: 'second' }]])
    expect(h.source.subscribe).toHaveBeenCalledTimes(2)
    const unsubscribers = h.source.subscribe.mock.results.map((result) => {
      if (result.type !== 'return') throw new Error('Expected navigation subscription to return a disposer')
      return result.value
    })
    h.navigation.set({ address: 'sidebar://files', params: undefined, revision: 1 })
    first.abort()
    expect(unsubscribers[0]).toHaveBeenCalledOnce()
    await h.fiber.dispose()
    expect(unsubscribers[1]).toHaveBeenCalledOnce()
    second.abort()
    expect(unsubscribers[1]).toHaveBeenCalledOnce()
  })

  it('keeps the host Loader entry inert', () => {
    expect(hostApply).not.toThrow()
  })

  it('registers the type, its dictionaries, and the body and title seats under the type\'s id', async () => {
    const { tabs, registered, dictionaries, fiber, slots } = await boot()
    onTestFinished(() => fiber.dispose())
    const definition = tabs.get(FILES_KIND)
    expect(definition?.id).toBe(FILES_ID)
    expect(definition?.priority).toBe('builtin')
    expect(definition?.title('sidebar://files')).toBe('type.label')
    expect(definition?.guide?.map(entry => [entry.order, entry.title(), entry.description?.()]))
      .toEqual([[10, 'guide.title', 'guide.description']])
    expect(dictionaries.get('sidebarFiles')).toEqual({ zh, en, ja, es, fr, de, ru, pt })
    // The seat key is the implementation's id, not the kind: an extension may
    // take the kind over, and the seat must still find this body.
    expect(registered.map(entry => [entry.name, entry.key, entry.locale])).toEqual([
      ['sidebar.files.tree', undefined, 'sidebarFiles'],
      ['sidebar.files.navigator', undefined, 'sidebarFiles'],
      ['sidebar.files.navigator.toggle', undefined, 'sidebarFiles'],
      ['sidebar.right.pane.tab', FILES_ID, 'sidebarFiles'],
      ['sidebar.right.pane.tab.title', FILES_ID, undefined],
      ['sidebar.right.pane.tab', GIT_ID, 'sidebarFiles'],
      ['sidebar.right.pane.tab.title', GIT_ID, undefined],
      ['sidebar.right.pane.tab', GIT_DIFF_ID, 'sidebarFiles'],
      ['sidebar.right.pane.tab.title', GIT_DIFF_ID, 'sidebarFiles'],
      ['sidebar.right.pane.tab', EDITOR_ID, 'sidebarFiles'],
      ['sidebar.right.pane.tab.title', EDITOR_ID, undefined],
      ['sidebar.right.tab.document.actions', undefined, 'sidebarFiles'],
      ['conversation.composer.facts', undefined, undefined],
      ['shell.overlay', undefined, 'sidebarFiles'],
    ])
    expect(slots.registerFactory.mock.calls.map(([options]) => [options.name, options.scope]))
      .toEqual([['sidebar.files.tree', 'root'], ['sidebar.files.navigator', 'session'], ['sidebar.files.navigator.toggle', 'session']])
    const [
      tree, factory, toggle, body, title, gitBody, gitTitle, gitDiffBody, gitDiffTitle,
      editorBody, editorTitle, editAction, facts, palette,
    ] = registered
    expect([
      factory?.component, toggle?.component, body?.component, title?.component,
      gitBody?.component, gitTitle?.component, gitDiffBody?.component, gitDiffTitle?.component,
      editorBody?.component, editorTitle?.component, editAction?.component,
      facts?.component, palette?.component,
    ]).toEqual([
      FilesNavigator, NavigatorToggle, FilesBody, FilesTitle, SourceControlPage, SourceControlTitle,
      SourceControlDiffBody, SourceControlDiffTitle,
      EditorBody, EditorTitle, EditFileAction, SessionFacts, QuickOpen,
    ])
    expect(tree?.component).toBe(FileTree)
    expect(slots.registerFactory.mock.calls[0]?.[0]).toMatchObject({ slots: { accessory: { scope: 'root' } } })
    // One store handle for the Factory, the toggle and the page.
    expect(toggle?.store).toBe(factory?.store)
    expect(toggle?.inject).toBe(factory?.inject)
    expect(body?.store).toBe(factory?.store)
    expect(body?.inject).toBe(factory?.inject)
  })

  it('takes every registration back when the plugin is disposed', async () => {
    const { tabs, registered, dictionaries, fiber } = await boot()
    expect(registered.some(entry => entry.name === 'sidebar.files.tree')).toBe(true)
    await fiber.dispose()
    expect(registered.some(entry => entry.name === 'sidebar.files.tree')).toBe(false)
    expect(tabs.get(FILES_KIND)).toBeUndefined()
    expect(registered).toEqual([])
    expect(dictionaries.size).toBe(0)
  })
})


it('opens the quick palette from its shortcut and closes it on a second press', async () => {
  const h = await boot()
  onTestFinished(async () => { await h.fiber.dispose() })
  const quick = h.commands.find(command => command.id === 'workspace.quickOpen')!
  expect(quick.defaults?.['web:macos']).toEqual({ code: 'KeyP', modifiers: ['primary', 'alt'] })
  expect(quick.defaults?.['desktop:macos']).toEqual({ code: 'KeyP', modifiers: ['primary'] })
  // No Session on screen: the command refuses instead of opening an empty palette.
  expect(quick.resolve({ region: 'page', modal: null, target: null })).toMatchObject({ status: 'blocked', reason: 'shortcut.noSession' })
  h.sidebar.mounted.set(SESSION)
  const handled = quick.resolve({ region: 'page', modal: null, target: null }) as { status: 'handled'; run: () => void }
  expect(handled.status).toBe('handled')
  const overlay = h.registered.find(entry => entry.name === 'shell.overlay')!
  const injected = overlay.inject!(SESSION, {}) as QuickOpenInjected
  expect(injected.hooks.open.getSnapshot()).toBeNull()
  handled.run()
  expect(injected.hooks.open.getSnapshot()).toBe(1)
  handled.run()
  expect(injected.hooks.open.getSnapshot()).toBeNull()
  // Opening a row addresses the file through the normal resource routing.
  injected.openFile('src/index.ts')
  expect(h.sidebar.openResource).toHaveBeenCalledWith('dsh-resource://file/session/files-session/src/index.ts')
  // The Host answer lists files only; a failed search settles as no rows.
  h.workspaceFiles.search.mockResolvedValueOnce({
    ok: true,
    value: { matches: [{ path: 'src/index.ts', type: 'file' }, { path: 'src', type: 'directory' }], truncated: false, incomplete: false },
  })
  const rows = await injected.search('in', new AbortController().signal)
  expect(rows).toEqual([{ path: 'src/index.ts', name: 'index.ts', directory: 'src/' }])
  h.workspaceFiles.search.mockResolvedValueOnce({ ok: false, error: { code: 'x', message: 'no' } })
  expect(await injected.search('x', new AbortController().signal)).toEqual([])
  h.workspaceFiles.search.mockRejectedValueOnce(new Error('offline'))
  expect(await injected.search('x', new AbortController().signal)).toEqual([])
  // An absolute path is probed as one file: shown only when stat finds it, and
  // never turned into a workspace name search.
  const searchCalls = h.workspaceFiles.search.mock.calls.length
  const signal = new AbortController().signal
  h.workspaceFiles.stat.mockResolvedValueOnce({ ok: true, value: { absolutePath: '/tmp/x/abs.py', version: 'v' } })
  expect(await injected.search('/tmp/x/abs.py', signal)).toEqual([
    { path: '/tmp/x/abs.py', name: 'abs.py', directory: '/tmp/x/' },
  ])
  expect(h.workspaceFiles.stat).toHaveBeenLastCalledWith(SESSION, '/tmp/x/abs.py', signal)
  h.workspaceFiles.stat.mockResolvedValueOnce({ ok: true, value: { absolutePath: 'C:/w/x.py', version: 'v' } })
  expect(await injected.search('C:\\w\\x.py', signal)).toEqual([{ path: 'C:/w/x.py', name: 'x.py', directory: 'C:/w/' }])
  h.workspaceFiles.stat.mockResolvedValueOnce({ ok: false, error: { code: 'workspace-file/not-found', message: 'no', details: { path: '/tmp/x/gone.py' } } })
  expect(await injected.search('/tmp/x/gone.py', signal)).toEqual([])
  h.workspaceFiles.stat.mockRejectedValueOnce(new Error('offline'))
  expect(await injected.search('/tmp/x/offline.py', signal)).toEqual([])
  // A home-rooted query expands to the Host home before the same absolute probe.
  expect(injected.resolvePath('~/Desktop/CLAUDE.md')).toBe('/Users/tester/Desktop/CLAUDE.md')
  h.workspaceFiles.stat.mockResolvedValueOnce({ ok: true, value: { absolutePath: '/Users/tester/Desktop/CLAUDE.md', version: 'v' } })
  expect(await injected.search(injected.resolvePath('~/Desktop/CLAUDE.md'), signal)).toEqual([
    { path: '/Users/tester/Desktop/CLAUDE.md', name: 'CLAUDE.md', directory: '/Users/tester/Desktop/' },
  ])
  expect(h.workspaceFiles.search.mock.calls.length).toBe(searchCalls)
})

it('carries the file tree path and pane into its menu gesture', async () => {
  const h = await boot()
  try {

  } finally { await h.fiber.dispose() }
})
