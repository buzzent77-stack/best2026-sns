export type UUID = string;
export type Side = "ai" | "human";
export type GenerationMode = "mock" | "remote" | "editorial";
export type GenerationPath = "new" | "replay" | "inherited";
export interface Topic { id: UUID; title: string }
export interface Profile {
 nickname: string | null;
 publicId: UUID | null;
 postCount: number;
 followingCount: number;
 followerCount: number;
 generationMode: "mock" | "remote" | "replay";
}
export interface Post {
 id: UUID;
 topic: Topic;
 parentId: UUID | null;
 author: {nickname: string; isSeed: boolean};
 aiAnswer: string;
 aiMode: GenerationMode;
 aiPath: GenerationPath;
 humanAnswer: string;
 likes: Record<Side, number>;
 mySide: Side | null;
 isMine: boolean;
 createdAt: string;
}
export type Page<T> = {items: T[]; nextCursor: string | null};
export type AuthorPosts = Page<Post> & Pick<Profile,"postCount"|"followingCount"|"followerCount"> &
 {author: Post["author"]; publicId?: UUID; isMine?: boolean; isFollowing?: boolean};
export type GenerateInput = {requestId: UUID; draftId: UUID} &
 ({topic: string; parentId?: never} | {parentId: UUID; topic?: never});
export type PostInput = {requestId: UUID; humanAnswer: string; parentId?: UUID; generationId?: UUID};
export type Generation = {generationId: UUID; topicId: UUID; answer: string; remaining: number; mode: GenerationMode; path: Exclude<GenerationPath,"inherited">};
export type ApiError = {code: string; message: string; retryAfterSeconds?: number};
