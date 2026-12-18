export interface StreamQuality {
  /** Target height in pixels: 24 to 1080 */
  height: number;
  /** Target framerate: 1 to 30 */
  fps: number;
}

export interface PeerInfo {
  peerId: string;
  memberId: string;
  name: string;
  isOwner: boolean;
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenEnabled: boolean;
  tag?: string;
  subtitle?: string;
  speakingColor?: string;
}

export const WHEEL_COLORS = [
  '#5b82b8',
  '#4e9a76',
  '#c96464',
  '#c49a45',
  '#8b6fc4',
  '#3e98a3',
  '#cf7a46',
  '#b86496',
] as const;

export const SPEAKING_BORDER_COLORS = [
  '#8fa8c8',
  '#8ab89d',
  '#d98a8a',
  '#d8be89',
  '#3b82f6',
  '#22c55e',
  '#ef4444',
  '#f59e0b',
  '#a855f7',
  '#06b6d4',
  '#ec4899',
  '#f3f2ee',
] as const;

export interface PollItem {
  id: string;
  creatorPeerId: string;
  creatorName: string;
  question: string;
  options: string[];
  votes: Record<string, number>;
  createdAt: number;
}

export interface SharedClock {
  mode: 'stopwatch' | 'timer';
  running: boolean;
  accumulatedMs: number;
  startedAt: number | null;
  durationMs: number;
}

export const ROOM_TAGS = [
  '🧻 Reunião no banheiro',
  '☕ Abastecendo o café',
  '🍕 Assaltando a geladeira',
  '🦵 Fui aliviar as pernas',
  '💧 Hidratando a máquina',
  '🐾 Atendendo meu pet',
  '📦 Chegou entrega aqui',
  '🎧 Só no modo rádio',
  '🎮 Modo tryhard ligado',
  '💻 Quebrando a cabeça',
  '📞 Ligação da vida real',
  '🛌 Lutando contra o sono',
  '🌬️ Fui respirar um ar',
  '🍔 Vou pegar um lanche',
  '🔇 Mic off, alma presente',
  '👀 De olho em tudo',
  '🔥 Modo foco total',
  '😂 Rindo no mudo',
  '⏳ Já volto em 2 min',
  '✨ Só curtindo a resenha',
] as const;

export interface ChatMessage {
  id: string;
  peerId: string;
  memberId: string;
  name: string;
  text: string;
  timestamp: number;
}

export interface JoinRequestItem {
  requestId: string;
  name: string;
  mode: 'owner' | 'vote';
  totalVoters: number;
  needed: number;
  yesCount: number;
  noCount: number;
}

export interface WaitingState {
  requestId: string;
  mode: 'empty' | 'owner' | 'vote';
  message: string;
  yesCount?: number;
  noCount?: number;
  needed?: number;
  totalVoters?: number;
}

export interface RemoteStreams {
  audioStream: MediaStream | null;
  cameraStream: MediaStream | null;
  screenStream: MediaStream | null;
  screenAudioStream: MediaStream | null;
}

export type BoardTool =
  | 'select'
  | 'pen'
  | 'eraser'
  | 'rect'
  | 'circle'
  | 'line'
  | 'arrow'
  | 'text'
  | 'stickman';

export interface BoardStroke {
  id: string;
  peerId?: string;
  tool: BoardTool;
  color: string;
  width: number;
  text?: string;
  groupId?: string;
  rotation?: number;
  points: Array<[number, number]>;
}

export const REACTION_EMOJIS = ['👍', '😂', '🔥', '👏', '❤️', '💀', '👀', '🎉'] as const;

export interface FloatingReaction {
  id: string;
  peerId: string;
  name: string;
  emoji: string;
  leftPct: number;
}

export type FunEvent =
  | {
      id: string;
      peerId: string;
      name: string;
      kind: 'coin';
      result: 'Cara' | 'Coroa';
      timestamp: number;
    }
  | {
      id: string;
      peerId: string;
      name: string;
      kind: 'dice';
      count: number;
      sides: number;
      modifier: number;
      rolls: number[];
      result: number;
      timestamp: number;
    }
  | {
      id: string;
      peerId: string;
      name: string;
      kind: 'wheel';
      options: string[];
      winnerIndex: number;
      winner: string;
      timestamp: number;
    };
