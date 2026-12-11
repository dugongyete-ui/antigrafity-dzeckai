import { ListProjectsResponse, ProjectItem, LibraryResponse } from '../types/response';

// Local build: projects/library are backed by the LS workspace, which this
// UI does not surface yet — return empty states, keep signatures.

const EMPTY_PROJECTS: ListProjectsResponse = { projects: [] };
const EMPTY_LIBRARY: LibraryResponse = { files: [] };

export async function getProjects(): Promise<ListProjectsResponse> {
  return EMPTY_PROJECTS;
}

export async function getProject(_projectId: string): Promise<ProjectItem> {
  throw new Error('Projects are not available in this build');
}

export async function createProject(name: string, _instruction?: string): Promise<ProjectItem> {
  throw new Error(`Projects are not available in this build (${name})`);
}

export async function updateProject(
  _projectId: string,
  _data: { name?: string; instruction?: string }
): Promise<ProjectItem> {
  throw new Error('Projects are not available in this build');
}

export async function deleteProject(_projectId: string): Promise<void> {
  return;
}

export async function pinProject(_projectId: string, _isPinned: boolean): Promise<ProjectItem> {
  throw new Error('Projects are not available in this build');
}

export async function getLibraryFiles(): Promise<LibraryResponse> {
  return EMPTY_LIBRARY;
}

export async function favoriteLibraryFile(
  fileId: string
): Promise<{ file_id: string; is_favorite: boolean }> {
  return { file_id: fileId, is_favorite: true };
}

export async function unfavoriteLibraryFile(
  fileId: string
): Promise<{ file_id: string; is_favorite: boolean }> {
  return { file_id: fileId, is_favorite: false };
}
