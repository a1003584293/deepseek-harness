/**
 * The editable Monaco page for one workspace file.
 *
 * The Host supplies the complete document and a version token; a save sends
 * both back so a file that changed on disk becomes a conflict instead of a
 * silent overwrite. The shell owns the Monaco vendor and its worker.
 */
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type { WorkspaceFileDocument, WorkspaceFileWrite } from '@deepseek-ai/dsh-api-workspace-files'
import type { InjectFace, PropsLocale, PropsRenderFactories, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SidebarRightTabDefinition, SidebarTextSelection } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { PaneId } from '@deepseek-ai/dsh-client-ui-dockkit/client'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { TranslateNS } from '@deepseek-ai/dsh-client-locale/client'
import { FileTypeIcon, IconBranchOutlineRegular, IconEditOutlineRegular, classifyFileType } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { isEditableFileAddress, parseFileAddress, sessionFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import { codeFontFamily, loadMonacoLanguage, monaco } from './monaco-api.ts'
import type { CodeAppearance, MonacoEditor, MonacoViewState } from './monaco-api.ts'
import css from './EditorBody.module.css'
import type {} from './locales.ts'

/** The tab kind of the editable document page. */
export const EDITOR_KIND = 'file-editor'

/** This implementation's identity in the tab system, and the key its body registers under. */
export const EDITOR_ID = '@deepseek-ai/dsh-client-ui-sidebar-files/editor'

declare module '@deepseek-ai/dsh-client-ui-sidebar-right/client' {
  interface SidebarRightTabParamsMap {
    /** One workspace file, absolute or relative to the Session workspace root. */
    'file-editor': { readonly path: string }
  }
}

/** The complete-file operations the editor calls for its Session. */
export interface EditorInjected {
  /** Load a complete UTF-8 document and its save version. */
  readonly readDocument: (path: string, signal: AbortSignal) => Promise<RemoteResult<WorkspaceFileDocument>>
  /** Replace the complete document, guarded by the loaded version. */
  readonly writeDocument: (
    path: string,
    text: string,
    expectedVersion: string | undefined,
    signal: AbortSignal,
  ) => Promise<RemoteResult<WorkspaceFileWrite>>
  /** The last address this editor content opened, for a restored page whose navigation params are gone. */
  readonly pathFor: (contentId: string) => string | undefined
  /** Remember the address this editor content opened. */
  readonly rememberPath: (contentId: string, path: string) => void
  /** Read the scroll and cursor state this Session last left for one path. */
  readonly viewStateFor: (path: string) => MonacoViewState | undefined
  /** Remember that state when the editor closes or reloads. */
  readonly rememberViewState: (path: string, state: MonacoViewState) => void
  /** Publish the current whole-line code selection to the composer indicator. */
  readonly reportSelection: (selection: SidebarTextSelection) => void
  /** Clear a selection that belongs to this editor. */
  readonly clearSelection: (selection: { readonly sessionId: SidebarTextSelection['sessionId']; readonly address: string }) => void
  /** Register the recovered file address so the tab menu and composer can name it. */
  readonly publishFile: (contentId: string, address: string) => void
  /** Drop that registration when this body unmounts. */
  readonly clearFile: (contentId: string, address: string) => void
  /** Open another file through the shared deduplicating editor opener. */
  readonly openEditor: (path: string, pane: { readonly id: PaneId; readonly floating: boolean }) => void
  /** Read the workspace checkout's current branch for the status line. */
  readonly readBranch: (signal: AbortSignal) => Promise<string | null>
  /** Live account facts for the status line and the code font and palette. */
  readonly hooks: {
    readonly accountName: ObservableSnapshot<string | undefined>
    readonly accountBalance: ObservableSnapshot<string | undefined>
    readonly theme: ObservableSnapshot<CodeAppearance>
  }
}

/** The title's access to the address a restored page recovered. */
export interface EditorTitleInjected {
  readonly pathFor: (contentId: string) => string | undefined
}

/** Standard tab seat, namespace copy, and the complete-file operations. */
export type EditorBodyProps = PropsRuntime<'sidebar.right.pane.tab'> & PropsRenderFactories
  & PropsLocale<'sidebarFiles'> & InjectFace<EditorInjected>

/** The editor type's registry definition. */
export function editorDefinition(t: TranslateNS<'sidebarFiles'>): SidebarRightTabDefinition {
  return {
    id: EDITOR_ID,
    kind: EDITOR_KIND,
    multiple: true,
    priority: 'builtin',
    title: () => t('editor.title'),
  }
}

/** The tab title: the file's type glyph and basename. */
export function EditorTitle({ useTabInfo, pathFor }: PropsRuntime<'sidebar.right.pane.tab.title'> & InjectFace<EditorTitleInjected>): ReactNode {
  const { tab } = useTabInfo()
  const address = tab.navigation.params?.path ?? pathFor(tab.contentId) ?? ''
  const name = (parseFileAddress(address)?.path ?? address).split(/[\\/]/).pop() ?? address
  return (
    <>
      <FileTypeIcon kind={classifyFileType(name)} size={16} className={css.titleIcon} />
      <span className={css.titleText}>{name}</span>
    </>
  )
}

/** The navigator and toggle share the tab's runtime and factory renderer. */
type EditorNavigatorSeatProps = Pick<PropsRuntime<'sidebar.right.pane.tab'>, 'useTabInfo'> & PropsRenderFactories
  & Pick<EditorInjected, 'openEditor'>

/** The navigator toggle needs neither the opener nor the tab's store. */
type EditorNavigatorToggleProps = Pick<PropsRuntime<'sidebar.right.pane.tab'>, 'useTabInfo'> & PropsRenderFactories

/** The workspace navigator beside the editor's content row. */
const EditorNavigator = memo(function EditorNavigator({ useTabInfo, renderFactorySlot, openEditor }: EditorNavigatorSeatProps): ReactNode {
  const { tab, panel } = useTabInfo()
  const onOpen = useCallback((address: string): void => {
    if (isEditableFileAddress(address)) {
      openEditor(address, { id: panel.id, floating: panel.isFloating })
      return
    }
    if (panel.isFloating) tab.actions.openResource(address)
    else tab.actions.openResource(address, { paneId: panel.id })
  }, [openEditor, tab.actions, panel.id, panel.isFloating])
  const onEdit = useCallback((address: string): void => {
    openEditor(address, { id: panel.id, floating: panel.isFloating })
  }, [openEditor, panel.id, panel.isFloating])
  return renderFactorySlot('sidebar.files.navigator', { useTabInfo, page: false, onOpen, onEdit })
})

/** The navigator's show/hide control in the editor header. */
const EditorNavigatorToggle = memo(function EditorNavigatorToggle({
  useTabInfo, renderFactorySlot,
}: EditorNavigatorToggleProps): ReactNode {
  return renderFactorySlot('sidebar.files.navigator.toggle', { useTabInfo })
})

/** Languages registered by the shell's selective Monaco vendor, in picker order. */
const EDITOR_LANGUAGES: readonly { readonly id: string; readonly label: string }[] = [
  { id: 'plaintext', label: 'Plain Text' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'json', label: 'JSON' },
  { id: 'yaml', label: 'YAML' },
  { id: 'javascript', label: 'JavaScript' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'python', label: 'Python' },
  { id: 'shell', label: 'Shell' },
  { id: 'html', label: 'HTML' },
  { id: 'css', label: 'CSS' },
  { id: 'sql', label: 'SQL' },
  { id: 'go', label: 'Go' },
  { id: 'rust', label: 'Rust' },
  { id: 'java', label: 'Java' },
  { id: 'cpp', label: 'C / C++' },
  { id: 'csharp', label: 'C#' },
  { id: 'php', label: 'PHP' },
  { id: 'ruby', label: 'Ruby' },
  { id: 'xml', label: 'XML' },
  { id: 'ini', label: 'INI / TOML' },
  { id: 'dockerfile', label: 'Dockerfile' },
]

/** Monaco language id from the file extension. */
function languageOf(path: string): string {
  const extension = path.split('.').pop()?.toLowerCase() ?? ''
  const known: Record<string, string> = {
    ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
    js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
    json: 'json', jsonc: 'json', md: 'markdown', markdown: 'markdown',
    yml: 'yaml', yaml: 'yaml', py: 'python', sh: 'shell', bash: 'shell', zsh: 'shell',
    html: 'html', htm: 'html', css: 'css', scss: 'scss', less: 'less', xml: 'xml',
    sql: 'sql', go: 'go', rs: 'rust', java: 'java', c: 'c', h: 'c', cpp: 'cpp',
    cc: 'cpp', cxx: 'cpp', hpp: 'cpp', cs: 'csharp', php: 'php', rb: 'ruby',
    toml: 'ini', ini: 'ini', conf: 'ini', dockerfile: 'dockerfile',
  }
  return known[extension] ?? 'plaintext'
}

/**
 * Render one editable document.
 * @param props - the tab occurrence, namespace copy, and complete-file operations.
 * @returns the editor header above the Monaco surface.
 */
export function EditorBody({
  sessionId, useSessions, useTabInfo, readDocument, writeDocument, pathFor, rememberPath, viewStateFor, rememberViewState,
  reportSelection, clearSelection, publishFile, clearFile, openEditor, readBranch, useAccountName, useAccountBalance, useTheme,
  renderFactorySlot, t,
}: EditorBodyProps): ReactNode {
  const { tab } = useTabInfo()
  const address = tab.navigation.params?.path ?? pathFor(tab.contentId) ?? ''
  const path = parseFileAddress(address)?.path ?? address
  const fileAddress = path === '' ? '' : address.startsWith('dsh-resource://file/') ? address : sessionFileAddress(sessionId, path)
  const sessionTitle = useSessions(state => state.byId[sessionId]?.displayTitle)
  const workspacePath = useSessions(state => state.byId[sessionId]?.cwd)
  const accountName = useAccountName(value => value)
  const accountBalance = useAccountBalance(value => value)
  const appearance = useTheme(value => value)
  const [branch, setBranch] = useState<string>()
  const [document, setDocument] = useState<WorkspaceFileDocument>()
  const [text, setText] = useState('')
  const [language, setLanguage] = useState(() => languageOf(path))
  const [error, setError] = useState<string>()
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const editorRef = useRef<MonacoEditor | undefined>(undefined)
  const savedText = useRef('')
  const version = useRef<string | undefined>(undefined)
  const savingRef = useRef(false)
  const readRef = useRef(readDocument)
  readRef.current = readDocument
  const writeRef = useRef(writeDocument)
  writeRef.current = writeDocument
  const tRef = useRef(t)
  tRef.current = t
  const rememberRef = useRef(rememberPath)
  rememberRef.current = rememberPath
  const publishRef = useRef(publishFile)
  publishRef.current = publishFile
  const clearFileRef = useRef(clearFile)
  clearFileRef.current = clearFile
  const saveRef = useRef<() => void>(() => {})
  const readBranchRef = useRef(readBranch)
  readBranchRef.current = readBranch
  const viewStateForRef = useRef(viewStateFor)
  viewStateForRef.current = viewStateFor
  const rememberViewStateRef = useRef(rememberViewState)
  rememberViewStateRef.current = rememberViewState
  const appearanceRef = useRef(appearance)
  appearanceRef.current = appearance

  useEffect(() => { setLanguage(languageOf(path)) }, [path])

  useEffect(() => {
    const controller = new AbortController()
    setBranch(undefined)
    void readBranchRef.current(controller.signal).then((value) => {
      if (!controller.signal.aborted) setBranch(value ?? undefined)
    }).catch(() => { if (!controller.signal.aborted) setBranch(undefined) })
    return () => { controller.abort() }
  }, [sessionId])

  // Restored page tabs have no navigation params; register the address from
  // the persisted content identity so the title, tab menu, and composer chip
  // can name this file again.
  useEffect(() => {
    if (fileAddress === '') return
    publishRef.current(tab.contentId, fileAddress)
    return () => { clearFileRef.current(tab.contentId, fileAddress) }
  }, [fileAddress, tab.contentId])

  useEffect(() => {
    if (address === '') {
      setDocument(undefined)
      setError(undefined)
      setDirty(false)
      return
    }
    rememberRef.current(tab.contentId, address)
    const controller = new AbortController()
    setDocument(undefined)
    setError(undefined)
    setDirty(false)
    void (async () => {
      try {
        const result = await readRef.current(path, controller.signal)
        if (controller.signal.aborted) return
        if (result.ok) {
          savedText.current = result.value.text
          version.current = result.value.version
          setText(result.value.text)
          setDocument(result.value)
        } else setError(tRef.current('editor.readFailed', { message: result.error.message }))
      } catch (cause: unknown) {
        if (!controller.signal.aborted) {
          setError(tRef.current('editor.readFailed', { message: cause instanceof Error ? cause.message : String(cause) }))
        }
      }
    })()
    return () => { controller.abort() }
  }, [address, path, reloadKey, tab.contentId])

  const save = useCallback(async (): Promise<void> => {
    if (document === undefined || savingRef.current) return
    const editor = editorRef.current
    const value = editor === undefined ? text : editor.getValue()
    if (value === savedText.current) {
      setDirty(false)
      return
    }
    savingRef.current = true
    setSaving(true)
    setError(undefined)
    const controller = new AbortController()
    try {
      const result = await writeRef.current(path, value, version.current, controller.signal)
      if (result.ok) {
        version.current = result.value.version
        savedText.current = value
        setDirty(false)
      } else if (result.error.code === 'workspace-file/stale-version') {
        setError(t('editor.conflict'))
      } else setError(t('editor.saveFailed', { message: result.error.message }))
    } catch (cause: unknown) {
      setError(t('editor.saveFailed', { message: cause instanceof Error ? cause.message : String(cause) }))
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }, [document, path, text, t])
  saveRef.current = () => { void save() }

  useEffect(() => {
    const api = monaco()
    const editor = editorRef.current
    const model = editor?.getModel()
    if (api === undefined || model === undefined || model === null) return
    let cancelled = false
    void loadMonacoLanguage(language).then(() => {
      if (!cancelled && editorRef.current === editor) api.editor.setModelLanguage(model, language)
    })
    return () => { cancelled = true }
  }, [language])

  useEffect(() => {
    const api = monaco()
    const host = hostRef.current
    if (api === undefined || host === null || document === undefined) return
    let cancelled = false
    let model: ReturnType<typeof api.editor.createModel> | undefined
    let editor: ReturnType<typeof api.editor.create> | undefined
    let change: { dispose(): void } | undefined
    let select: { dispose(): void } | undefined
    const keydown = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        saveRef.current()
      }
    }
    host.addEventListener('keydown', keydown, true)
    const initialLanguage = languageOf(path)
    void loadMonacoLanguage(initialLanguage).then(() => {
      if (cancelled) return
      model = api.editor.createModel(document.text, initialLanguage)
      const appearanceNow = appearanceRef.current
      const created = api.editor.create(host, {
        model,
        automaticLayout: true,
        readOnly: false,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        fontSize: appearanceNow.fontSizes.code,
        fontFamily: codeFontFamily(appearanceNow),
        scrollbar: { verticalScrollbarSize: 16, horizontalScrollbarSize: 16 },
        tabSize: 2,
        theme: appearanceNow.active.colorScheme === 'dark' ? 'vs-dark' : 'vs',
      })
      editor = created
      editorRef.current = created
      const savedView = viewStateForRef.current(path)
      if (savedView !== undefined) created.restoreViewState(savedView)
      change = created.onDidChangeModelContent(() => {
        const value = created.getValue()
        setText(value)
        setDirty(value !== savedText.current)
      })
      const report = (): void => {
        if (fileAddress === '') return
        const selection = created.getSelection()
        if (selection === null || (selection.startLineNumber === selection.endLineNumber
          && selection.startColumn === selection.endColumn)) {
          clearSelection({ sessionId, address: fileAddress })
          return
        }
        const endLine = selection.endColumn === 1 && selection.endLineNumber > selection.startLineNumber
          ? selection.endLineNumber - 1
          : selection.endLineNumber
        reportSelection({ sessionId, address: fileAddress, startLine: selection.startLineNumber, endLine })
      }
      select = created.onDidChangeCursorSelection(report)
      report()
      created.addCommand(api.KeyMod.CtrlCmd | api.KeyCode.KeyS, () => { saveRef.current() })
    }).catch((cause: unknown) => {
      if (!cancelled) setError(tRef.current('editor.readFailed', { message: cause instanceof Error ? cause.message : String(cause) }))
    })
    return () => {
      cancelled = true
      host.removeEventListener('keydown', keydown, true)
      select?.dispose()
      change?.dispose()
      const savedView = editor?.saveViewState()
      if (savedView !== null && savedView !== undefined) rememberViewStateRef.current(path, savedView)
      editor?.dispose()
      model?.dispose()
      if (fileAddress !== '') clearSelection({ sessionId, address: fileAddress })
      editorRef.current = undefined
    }
  }, [document, path])

  // Monaco's theme is global to the shell-owned vendor: one change reaches the
  // editor and the source-control diff together, while font changes update the
  // live editor without rebuilding its model or losing the view state.
  useEffect(() => {
    monaco()?.editor.setTheme(appearance.active.colorScheme === 'dark' ? 'vs-dark' : 'vs')
  }, [appearance.active.colorScheme])

  useEffect(() => {
    editorRef.current?.updateOptions({
      fontSize: appearance.fontSizes.code,
      fontFamily: codeFontFamily(appearance),
    })
  }, [appearance.fontSizes.code, appearance.fontFamilies.code])

  if (path === '') {
    return (
      <div className={css.page} data-file-editor>
        <p className={css.note}>{t('editor.noFile')}</p>
      </div>
    )
  }
  if (document === undefined) {
    return (
      <div className={css.page} data-file-editor>
        {error === undefined
          ? <p className={css.note}>{t('loading')}</p>
          : <div className={css.error} role="alert" data-editor-error>{error}</div>}
        {error === undefined ? null : <button type="button" className={css.action} onClick={() => { setReloadKey(key => key + 1) }}>{t('reload')}</button>}
      </div>
    )
  }

  const name = path.split(/[\\/]/).pop() ?? path
  const workspaceName = workspacePath?.split(/[\\/]/).filter(Boolean).pop()
  return (
    <div className={css.page} data-file-editor>
      <div className={css.header}>
        <span className={css.path} title={path}>
          <FileTypeIcon kind={classifyFileType(name)} size={16} />
          {name}
          {dirty ? <span className={css.dirty} title={t('editor.dirty')} aria-label={t('editor.dirty')} /> : null}
        </span>
        <button type="button" className={css.action} disabled={saving || !dirty} onClick={() => { saveRef.current() }}>
          {saving ? t('editor.saving') : t('editor.save')}
        </button>
        <button type="button" className={css.action} disabled={saving} onClick={() => { setReloadKey(key => key + 1) }}>
          {t('editor.revert')}
        </button>
        <EditorNavigatorToggle useTabInfo={useTabInfo} renderFactorySlot={renderFactorySlot} />
      </div>
      {error === undefined ? null : <div className={css.error} role="alert" data-editor-error>{error}</div>}
      <div className={css.editorRow} data-files-navigator-row>
        {monaco() === undefined
          ? <textarea className={css.fallback} value={text} spellCheck={false} onChange={(event) => {
            setText(event.target.value)
            setDirty(event.target.value !== savedText.current)
          }} />
          : <div ref={hostRef} className={css.host} data-monaco-editor />}
        <EditorNavigator useTabInfo={useTabInfo} renderFactorySlot={renderFactorySlot} openEditor={openEditor} />
      </div>
      <footer className={css.footer}>
        {branch === undefined ? null : <span className={css.branch} title={branch} data-editor-branch>
          <IconBranchOutlineRegular size={12} />
          <span className={css.branchLabel}>{branch}</span>
        </span>}
        <div className={css.status} data-editor-status>
          {sessionTitle === undefined ? null
            : <span className={css.statusItem} title={sessionTitle} data-editor-session>{sessionTitle}</span>}
          {workspaceName === undefined ? null
            : <span className={css.statusItem} title={workspacePath} data-editor-workspace>{workspaceName}</span>}
          {accountName === undefined ? null
            : <span className={css.statusItem} title={accountName} data-editor-account>{accountName}</span>}
          {accountBalance === undefined ? null
            : <span className={`${css.statusItem} ${css.statusBalance}`} title={accountBalance} data-editor-balance>{accountBalance}</span>}
        </div>
        <select className={css.language} value={language} aria-label={t('editor.language')}
          onChange={(event) => { setLanguage(event.target.value) }}>
          {EDITOR_LANGUAGES.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
        </select>
      </footer>
    </div>
  )
}

/** The action contribution injected into a text preview's header. */
export interface EditFileActionInjected {
  /** Open one absolute Host path in this Session's editor. */
  readonly openEditor: (path: string) => void
}

/** Standard preview-action owner, namespace copy, and the editor opener. */
export type EditFileActionProps =
  & PropsRuntime<'sidebar.right.tab.document.actions'>
  & PropsLocale<'sidebarFiles'>
  & InjectFace<EditFileActionInjected>

/**
 * The text preview's edit button.
 * @param props - the previewed file's absolute path and the opener.
 * @returns a compact toolbar button.
 */
export function EditFileAction({ absolutePath, openEditor, t }: EditFileActionProps): ReactNode {
  return (
    <button type="button" className={css.previewAction} aria-label={t('editor.open')} title={t('editor.open')}
      onClick={() => { openEditor(absolutePath) }}>
      <IconEditOutlineRegular size={14} />
      <span>{t('editor.edit')}</span>
    </button>
  )
}
