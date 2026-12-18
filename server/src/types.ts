import type { WebSocket } from 'ws';

export interface ApprovedMember {
  memberId: string;
  name: string;
  approvedAt: number;
}

export interface RoomRecord {
  id: string;
  name: string;
  ownerTokenHash: string;
  requireApprovalEveryTime: boolean;
  /** Keyed by SHA-256 hash of memberToken */
  approvedMembers: Record<string, ApprovedMember>;
  revokedMemberIds: string[];
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  peerId: string;
  memberId: string;
  name: string;
  text: string;
  timestamp: number;
}

export interface Participant {
  peerId: string;
  memberId: string;
  name: string;
  isOwner: boolean;
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenEnabled: boolean;
  tag?: string;
  ws: WebSocket;
}

export interface PendingJoinRequest {
  requestId: string;
  name: string;
  candidateToken: string;
  candidateTokenHash: string;
  ws: WebSocket;
  votes: Map<string, boolean>;
  createdAt: number;
}

export type BoardTool = 'pen' | 'eraser' | 'rect' | 'circle' | 'line' | 'arrow' | 'text';

export interface BoardStroke {
  id: string;
  peerId: string;
  tool: BoardTool;
  color: string;
  width: number;
  text?: string;
  points: Array<[number, number]>;
}

export interface ActiveRoom {
  roomId: string;
  participants: Map<string, Participant>;
  /** Saved 100% while at least 1 participant is in the room; wiped when empty */
  chatHistory: ChatMessage[];
  boardStrokes: BoardStroke[];
  pendingRequests: Map<string, PendingJoinRequest>;
}
