import { invoke } from "@tauri-apps/api/core"
import { getAuthToken } from "@/lib/auth-storage"

export interface WorkspaceSummary {
  id: string
  name: string
  description: string
  repoPath: string
  createdAt: string
  isDemo?: boolean | null
  demoschemaVersion?: number | null
}

export interface WorkspaceDetail extends WorkspaceSummary {
  members: Member[]
  gitRemoteUrl: string | null
  defaultBookmark: string | null
  isDemo?: boolean | null
  demoschemaVersion?: number | null
}

export interface Member {
  userId: string
  email: string
  role: string
}

export interface FileNode {
  name: string
  path: string
  type: "file" | "directory"
  children: FileNode[]
}

export interface ChangeInfo {
  changeId: string
  title: string
  description: string
  authorEmail: string
  status: string
  bookmark: string | null
  createdAt: string
  updatedAt: string
}

export interface DiffResult {
  changeId: string
  diff: string
}

export interface NotificationData {
  id: string
  kind: string
  message: string
  createdAt: string
  read: boolean
}

export async function workspaceList(): Promise<WorkspaceSummary[]> {
  return invoke("workspace_list")
}

export async function workspaceCreate(
  name: string,
  description: string
): Promise<WorkspaceSummary> {
  return invoke("workspace_create", { name, description })
}

export async function workspaceCreateDemo(): Promise<WorkspaceSummary> {
  return invoke("workspace_create_demo")
}

export async function workspaceImport(
  repoPath: string,
  name: string,
  description: string,
): Promise<WorkspaceSummary> {
  return invoke("workspace_import", { repoPath, name, description })
}

export async function workspacePickRepoPath(): Promise<string | null> {
  return invoke("workspace_pick_repo_path")
}

export async function workspaceGet(id: string): Promise<WorkspaceDetail> {
  return invoke("workspace_get", { id })
}

export async function workspaceMembersSet(
  workspaceId: string,
  members: Member[],
): Promise<void> {
  return invoke("workspace_members_set", { workspaceId, members })
}

export async function workspaceDelete(id: string): Promise<void> {
  return invoke("workspace_delete", { id })
}

export async function documentTree(
  workspaceId: string
): Promise<FileNode[]> {
  return invoke("document_tree", { workspaceId })
}

export async function documentRead(
  workspaceId: string,
  filePath: string
): Promise<string> {
  return invoke("document_read", { workspaceId, filePath })
}

export async function documentWrite(
  workspaceId: string,
  filePath: string,
  content: string
): Promise<void> {
  return invoke("document_write", { workspaceId, filePath, content })
}

export interface SaveDocumentResult {
  generation: number
  contentHash: string
}

export interface RecoveryBufferData {
  generation: number
  content: string
  diskHash: string | null
  updatedAt: string
}

export async function documentSave(
  workspaceId: string,
  filePath: string,
  content: string,
  generation: number,
  expectedDiskHash: string | null = null,
): Promise<SaveDocumentResult> {
  return invoke("document_save", {
    workspaceId,
    filePath,
    content,
    generation,
    expectedDiskHash,
  })
}

export async function documentRecoveryGet(
  workspaceId: string,
  filePath: string,
): Promise<RecoveryBufferData | null> {
  return invoke("document_recovery_get", { workspaceId, filePath })
}

export async function documentRecoveryDiscard(
  workspaceId: string,
  filePath: string,
): Promise<void> {
  return invoke("document_recovery_discard", { workspaceId, filePath })
}

export async function documentCreate(
  workspaceId: string,
  filePath: string
): Promise<void> {
  return invoke("document_create", { workspaceId, filePath })
}

export async function documentDelete(
  workspaceId: string,
  filePath: string
): Promise<void> {
  return invoke("document_delete", { workspaceId, filePath })
}

export async function documentRename(
  workspaceId: string,
  oldPath: string,
  newPath: string
): Promise<void> {
  return invoke("document_rename", { workspaceId, oldPath, newPath })
}

export async function documentRender(content: string): Promise<string> {
  return invoke("document_render", { content })
}

export async function changeCurrent(
  workspaceId: string
): Promise<string> {
  return invoke("change_current", { workspaceId })
}

export async function changeList(
  workspaceId: string
): Promise<ChangeInfo[]> {
  return invoke("change_list", { workspaceId })
}

export async function changeDiff(
  workspaceId: string,
  from: string,
  to: string
): Promise<DiffResult> {
  return invoke("change_diff", { workspaceId, from, to })
}

export async function changeMerge(
  workspaceId: string,
  bookmark: string,
  changeId: string
): Promise<void> {
  return invoke("change_merge", { workspaceId, bookmark, changeId })
}

export async function changeNew(
  workspaceId: string
): Promise<string> {
  return invoke("change_new", { workspaceId })
}

export async function changeDescribe(
  workspaceId: string,
  message: string,
  changeId?: string
): Promise<void> {
  return invoke("change_describe", { workspaceId, message, changeId: changeId ?? null })
}

export async function changeAbandon(
  workspaceId: string,
  changeId: string
): Promise<void> {
  return invoke("change_abandon", { workspaceId, changeId })
}

export async function historyList(
  workspaceId: string
): Promise<ChangeInfo[]> {
  return invoke("history_list", { workspaceId })
}

export async function documentRestore(
  workspaceId: string,
  changeId: string
): Promise<string> {
  return invoke("document_restore", { workspaceId, changeId })
}

export async function gitConnect(
  workspaceId: string,
  remoteUrl: string
): Promise<void> {
  return invoke("git_connect", { workspaceId, remoteUrl })
}

export async function gitPush(workspaceId: string): Promise<void> {
  return invoke("git_push", { workspaceId })
}

export interface ConflictFile {
  path: string
}

export interface SyncStatus {
  state: "disconnected" | "synced" | "ahead" | "behind" | "diverged" | "conflicted" | string
  ahead: number
  behind: number
  conflicted: boolean
  conflictFiles: ConflictFile[]
  remoteLabel: string | null
}

export async function gitFetch(workspaceId: string): Promise<SyncStatus> {
  return invoke("git_fetch", { workspaceId })
}

export async function gitSyncStatus(workspaceId: string): Promise<SyncStatus> {
  return invoke("git_sync_status", { workspaceId })
}

export async function documentWriteAsset(
  workspaceId: string,
  fileName: string,
  bytes: number[],
): Promise<string> {
  return invoke("document_write_asset", { workspaceId, fileName, bytes })
}

export interface DocumentMeta {
  path: string
  ownerEmail: string | null
  lastReviewedAt: string | null
}

export async function documentMetaList(workspaceId: string): Promise<DocumentMeta[]> {
  return invoke("document_meta_list", { workspaceId })
}

export async function documentMetaSet(
  workspaceId: string,
  filePath: string,
  ownerEmail: string | null,
  lastReviewedAt: string | null,
): Promise<DocumentMeta> {
  return invoke("document_meta_set", {
    workspaceId,
    filePath,
    ownerEmail,
    lastReviewedAt,
  })
}

export async function notificationList(
  workspaceId: string,
): Promise<NotificationData[]> {
  return invoke("notification_list", { workspaceId })
}

export async function notificationMarkRead(
  workspaceId: string,
  eventId: string,
): Promise<void> {
  return invoke("notification_mark_read", { workspaceId, eventId })
}

export interface ReviewerData {
  email: string
  status: string
}

export interface ChangeReviewData {
  jjChangeId: string
  title: string
  description: string
  authorEmail: string
  status: string
  bookmark: string | null
  reviewers: ReviewerData[]
  createdAt: string
  updatedAt: string
  mergedAt: string | null
}

export interface CommentData {
  id: string
  jjChangeId: string
  filePath: string
  headingPath: string[]
  blockIndex: number
  contentHash: string
  body: string
  authorEmail: string
  status: string
  createdAt: string
  updatedAt: string
}

export async function reviewRequest(
  workspaceId: string,
  changeId: string,
  title: string,
  description: string,
  reviewerEmails: string[]
): Promise<ChangeReviewData> {
  return invoke("review_request", {
    workspaceId,
    changeId,
    title,
    description,
    authToken: getAuthToken(),
    reviewerEmails,
  })
}

export async function reviewGet(
  workspaceId: string,
  changeId: string
): Promise<ChangeReviewData | null> {
  return invoke("review_get", { workspaceId, changeId })
}

export async function reviewApprove(
  workspaceId: string,
  changeId: string,
): Promise<ChangeReviewData> {
  return invoke("review_approve", { workspaceId, changeId, authToken: getAuthToken() })
}

export async function reviewRequestChanges(
  workspaceId: string,
  changeId: string,
): Promise<ChangeReviewData> {
  return invoke("review_request_changes", { workspaceId, changeId, authToken: getAuthToken() })
}

export async function commentList(
  workspaceId: string,
  changeId: string
): Promise<CommentData[]> {
  return invoke("comment_list", { workspaceId, changeId })
}

export async function commentCreate(
  workspaceId: string,
  changeId: string,
  filePath: string,
  headingPath: string[],
  blockIndex: number,
  blockContent: string,
  body: string
): Promise<CommentData> {
  return invoke("comment_create", {
    workspaceId,
    changeId,
    filePath,
    headingPath,
    blockIndex,
    blockContent,
    body,
    authToken: getAuthToken(),
  })
}

export async function commentResolve(
  workspaceId: string,
  commentId: string
): Promise<void> {
  return invoke("comment_resolve", { workspaceId, commentId, authToken: getAuthToken() })
}

export async function commentDelete(
  workspaceId: string,
  commentId: string
): Promise<void> {
  return invoke("comment_delete", { workspaceId, commentId, authToken: getAuthToken() })
}

export interface SearchResult {
  filePath: string
  fileName: string
  snippet: string
  match: string
}

export async function documentSearch(
  workspaceId: string,
  query: string
): Promise<SearchResult[]> {
  return invoke("document_search", { workspaceId, query })
}
