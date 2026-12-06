import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Crown, RotateCcw, Repeat } from 'lucide-react';

/**
 * ChessView — a self-contained chess game with a built-in minimax AI.
 *
 * Like PianoView / DuckHuntView, this is a single-file launcher overlay:
 * the engine (move generation, legality, castling, en passant, promotion,
 * check / checkmate / stalemate) and a small alpha-beta AI all live here.
 *
 * Board representation: a length-64 array indexed 0..63 where index 0 = a8
 * (top-left) and index 63 = h1 (bottom-right). file = i % 8, rank = i >> 3.
 * Pieces are 2-char strings: colour ('w' | 'b') + type ('P N B R Q K').
 */

// ── Types ────────────────────────────────────────────────────────────────

type Color = 'w' | 'b';
type PieceType = 'P' | 'N' | 'B' | 'R' | 'Q' | 'K';
type Piece = string; // e.g. 'wP', 'bK'
type Square = number; // 0..63

type Castling = { wK: boolean; wQ: boolean; bK: boolean; bQ: boolean };

interface Move {
  from: Square;
  to: Square;
  piece: Piece;
  captured?: Piece;
  promotion?: PieceType;
  flag?: 'double' | 'enpassant' | 'castle-k' | 'castle-q';
}

interface Position {
  board: (Piece | null)[];
  turn: Color;
  castling: Castling;
  ep: Square | -1; // en-passant target square
}

// ── Helpers ──────────────────────────────────────────────────────────────

const colorOf = (p: Piece): Color => p[0] as Color;
const typeOf = (p: Piece): PieceType => p[1] as PieceType;
const fileOf = (s: Square) => s & 7;
const rankOf = (s: Square) => s >> 3;
const onBoard = (f: number, r: number) => f >= 0 && f < 8 && r >= 0 && r < 8;
const sq = (f: number, r: number) => r * 8 + f;
const enemy = (c: Color): Color => (c === 'w' ? 'b' : 'w');

const KNIGHT_D = [
  [1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2],
];
const KING_D = [
  [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
];
const BISHOP_D = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ROOK_D = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function initialBoard(): (Piece | null)[] {
  const back: PieceType[] = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
  const b: (Piece | null)[] = new Array(64).fill(null);
  for (let f = 0; f < 8; f++) {
    b[sq(f, 0)] = 'b' + back[f];
    b[sq(f, 1)] = 'bP';
    b[sq(f, 6)] = 'wP';
    b[sq(f, 7)] = 'w' + back[f];
  }
  return b;
}

function initialPosition(): Position {
  return {
    board: initialBoard(),
    turn: 'w',
    castling: { wK: true, wQ: true, bK: true, bQ: true },
    ep: -1,
  };
}

const cloneBoard = (b: (Piece | null)[]) => b.slice();

// ── Move generation ──────────────────────────────────────────────────────

/** All pseudo-legal moves for the side to move (may leave own king in check). */
function pseudoMoves(pos: Position): Move[] {
  const { board, turn, castling, ep } = pos;
  const moves: Move[] = [];

  for (let s = 0; s < 64; s++) {
    const p = board[s];
    if (!p || colorOf(p) !== turn) continue;
    const t = typeOf(p);
    const f = fileOf(s);
    const r = rankOf(s);

    if (t === 'P') {
      const dir = turn === 'w' ? -1 : 1; // white moves up (toward rank 0)
      const startRank = turn === 'w' ? 6 : 1;
      const promoRank = turn === 'w' ? 0 : 7;
      const one = sq(f, r + dir);
      if (onBoard(f, r + dir) && !board[one]) {
        addPawn(moves, p, s, one, r + dir === promoRank);
        const two = sq(f, r + 2 * dir);
        if (r === startRank && !board[two]) {
          moves.push({ from: s, to: two, piece: p, flag: 'double' });
        }
      }
      for (const cf of [f - 1, f + 1]) {
        if (!onBoard(cf, r + dir)) continue;
        const cap = sq(cf, r + dir);
        const target = board[cap];
        if (target && colorOf(target) !== turn) {
          addPawn(moves, p, s, cap, r + dir === promoRank, target);
        } else if (cap === ep) {
          moves.push({ from: s, to: cap, piece: p, flag: 'enpassant', captured: enemy(turn) + 'P' });
        }
      }
    } else if (t === 'N') {
      for (const [df, dr] of KNIGHT_D) step(moves, board, p, s, f + df, r + dr, turn);
    } else if (t === 'K') {
      for (const [df, dr] of KING_D) step(moves, board, p, s, f + df, r + dr, turn);
      // Castling
      const rights = castling;
      if (turn === 'w' && r === 7 && f === 4) {
        if (rights.wK && !board[sq(5, 7)] && !board[sq(6, 7)] && board[sq(7, 7)] === 'wR')
          maybeCastle(moves, pos, s, sq(6, 7), 'castle-k', [sq(4, 7), sq(5, 7), sq(6, 7)]);
        if (rights.wQ && !board[sq(3, 7)] && !board[sq(2, 7)] && !board[sq(1, 7)] && board[sq(0, 7)] === 'wR')
          maybeCastle(moves, pos, s, sq(2, 7), 'castle-q', [sq(4, 7), sq(3, 7), sq(2, 7)]);
      } else if (turn === 'b' && r === 0 && f === 4) {
        if (rights.bK && !board[sq(5, 0)] && !board[sq(6, 0)] && board[sq(7, 0)] === 'bR')
          maybeCastle(moves, pos, s, sq(6, 0), 'castle-k', [sq(4, 0), sq(5, 0), sq(6, 0)]);
        if (rights.bQ && !board[sq(3, 0)] && !board[sq(2, 0)] && !board[sq(1, 0)] && board[sq(0, 0)] === 'bR')
          maybeCastle(moves, pos, s, sq(2, 0), 'castle-q', [sq(4, 0), sq(3, 0), sq(2, 0)]);
      }
    } else {
      const dirs = t === 'B' ? BISHOP_D : t === 'R' ? ROOK_D : KING_D;
      for (const [df, dr] of dirs) {
        let nf = f + df;
        let nr = r + dr;
        while (onBoard(nf, nr)) {
          const dest = sq(nf, nr);
          const occ = board[dest];
          if (!occ) {
            moves.push({ from: s, to: dest, piece: p });
          } else {
            if (colorOf(occ) !== turn) moves.push({ from: s, to: dest, piece: p, captured: occ });
            break;
          }
          nf += df;
          nr += dr;
        }
      }
    }
  }
  return moves;
}

function addPawn(moves: Move[], p: Piece, from: Square, to: Square, promo: boolean, captured?: Piece) {
  if (promo) {
    for (const pt of ['Q', 'R', 'B', 'N'] as PieceType[])
      moves.push({ from, to, piece: p, promotion: pt, captured });
  } else {
    moves.push({ from, to, piece: p, captured });
  }
}

function step(moves: Move[], board: (Piece | null)[], p: Piece, from: Square, nf: number, nr: number, turn: Color) {
  if (!onBoard(nf, nr)) return;
  const dest = sq(nf, nr);
  const occ = board[dest];
  if (!occ) moves.push({ from, to: dest, piece: p });
  else if (colorOf(occ) !== turn) moves.push({ from, to: dest, piece: p, captured: occ });
}

function maybeCastle(moves: Move[], pos: Position, from: Square, to: Square, flag: 'castle-k' | 'castle-q', path: Square[]) {
  // King may not start, pass through, or land on an attacked square.
  const opp = enemy(pos.turn);
  for (const s of path) if (squareAttacked(pos.board, s, opp)) return;
  moves.push({ from, to, piece: pos.turn + 'K', flag });
}

/** Is square `s` attacked by any piece of colour `by`? */
function squareAttacked(board: (Piece | null)[], s: Square, by: Color): boolean {
  const f = fileOf(s);
  const r = rankOf(s);
  // Pawns
  const pdir = by === 'w' ? 1 : -1; // attacker pawns sit one rank toward their home
  for (const df of [-1, 1]) {
    const af = f + df;
    const ar = r + pdir;
    if (onBoard(af, ar) && board[sq(af, ar)] === by + 'P') return true;
  }
  // Knights
  for (const [df, dr] of KNIGHT_D) {
    if (onBoard(f + df, r + dr) && board[sq(f + df, r + dr)] === by + 'N') return true;
  }
  // King
  for (const [df, dr] of KING_D) {
    if (onBoard(f + df, r + dr) && board[sq(f + df, r + dr)] === by + 'K') return true;
  }
  // Sliders
  for (const [df, dr] of BISHOP_D) {
    let nf = f + df, nr = r + dr;
    while (onBoard(nf, nr)) {
      const occ = board[sq(nf, nr)];
      if (occ) {
        if (colorOf(occ) === by && (typeOf(occ) === 'B' || typeOf(occ) === 'Q')) return true;
        break;
      }
      nf += df; nr += dr;
    }
  }
  for (const [df, dr] of ROOK_D) {
    let nf = f + df, nr = r + dr;
    while (onBoard(nf, nr)) {
      const occ = board[sq(nf, nr)];
      if (occ) {
        if (colorOf(occ) === by && (typeOf(occ) === 'R' || typeOf(occ) === 'Q')) return true;
        break;
      }
      nf += df; nr += dr;
    }
  }
  return false;
}

function kingSquare(board: (Piece | null)[], c: Color): Square {
  const k = c + 'K';
  for (let s = 0; s < 64; s++) if (board[s] === k) return s;
  return -1;
}

function inCheck(pos: Position, c: Color): boolean {
  const ks = kingSquare(pos.board, c);
  return ks >= 0 && squareAttacked(pos.board, ks, enemy(c));
}

/** Apply a move, returning the resulting position (immutably). */
function applyMove(pos: Position, m: Move): Position {
  const board = cloneBoard(pos.board);
  const c = pos.turn;
  const castling = { ...pos.castling };
  let ep: Square | -1 = -1;

  board[m.from] = null;
  board[m.to] = m.promotion ? c + m.promotion : m.piece;

  if (m.flag === 'enpassant') {
    const capRank = c === 'w' ? rankOf(m.to) + 1 : rankOf(m.to) - 1;
    board[sq(fileOf(m.to), capRank)] = null;
  } else if (m.flag === 'double') {
    ep = sq(fileOf(m.from), (rankOf(m.from) + rankOf(m.to)) / 2);
  } else if (m.flag === 'castle-k') {
    const r = c === 'w' ? 7 : 0;
    board[sq(5, r)] = c + 'R';
    board[sq(7, r)] = null;
  } else if (m.flag === 'castle-q') {
    const r = c === 'w' ? 7 : 0;
    board[sq(3, r)] = c + 'R';
    board[sq(0, r)] = null;
  }

  // Update castling rights
  if (typeOf(m.piece) === 'K') {
    if (c === 'w') { castling.wK = false; castling.wQ = false; }
    else { castling.bK = false; castling.bQ = false; }
  }
  const touch = (s: Square) => {
    if (s === sq(7, 7)) castling.wK = false;
    if (s === sq(0, 7)) castling.wQ = false;
    if (s === sq(7, 0)) castling.bK = false;
    if (s === sq(0, 0)) castling.bQ = false;
  };
  touch(m.from);
  touch(m.to);

  return { board, turn: enemy(c), castling, ep };
}

/** Legal moves = pseudo-legal moves that don't leave the mover's king in check. */
function legalMoves(pos: Position): Move[] {
  const out: Move[] = [];
  for (const m of pseudoMoves(pos)) {
    const next = applyMove(pos, m);
    if (!inCheck({ ...next, turn: pos.turn }, pos.turn)) out.push(m);
  }
  return out;
}

// ── AI: alpha-beta minimax ───────────────────────────────────────────────

const VALUE: Record<PieceType, number> = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };

// Piece-square tables (from white's perspective, index 0 = a8 .. 63 = h1).
const PST_PAWN = [
  0, 0, 0, 0, 0, 0, 0, 0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
  5, 5, 10, 25, 25, 10, 5, 5,
  0, 0, 0, 20, 20, 0, 0, 0,
  5, -5, -10, 0, 0, -10, -5, 5,
  5, 10, 10, -20, -20, 10, 10, 5,
  0, 0, 0, 0, 0, 0, 0, 0,
];
const PST_KNIGHT = [
  -50, -40, -30, -30, -30, -30, -40, -50,
  -40, -20, 0, 0, 0, 0, -20, -40,
  -30, 0, 10, 15, 15, 10, 0, -30,
  -30, 5, 15, 20, 20, 15, 5, -30,
  -30, 0, 15, 20, 20, 15, 0, -30,
  -30, 5, 10, 15, 15, 10, 5, -30,
  -40, -20, 0, 5, 5, 0, -20, -40,
  -50, -40, -30, -30, -30, -30, -40, -50,
];
const PST_BISHOP = [
  -20, -10, -10, -10, -10, -10, -10, -20,
  -10, 0, 0, 0, 0, 0, 0, -10,
  -10, 0, 5, 10, 10, 5, 0, -10,
  -10, 5, 5, 10, 10, 5, 5, -10,
  -10, 0, 10, 10, 10, 10, 0, -10,
  -10, 10, 10, 10, 10, 10, 10, -10,
  -10, 5, 0, 0, 0, 0, 5, -10,
  -20, -10, -10, -10, -10, -10, -10, -20,
];
const PST_ROOK = [
  0, 0, 0, 0, 0, 0, 0, 0,
  5, 10, 10, 10, 10, 10, 10, 5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  0, 0, 0, 5, 5, 0, 0, 0,
];
const PST_QUEEN = [
  -20, -10, -10, -5, -5, -10, -10, -20,
  -10, 0, 0, 0, 0, 0, 0, -10,
  -10, 0, 5, 5, 5, 5, 0, -10,
  -5, 0, 5, 5, 5, 5, 0, -5,
  0, 0, 5, 5, 5, 5, 0, -5,
  -10, 5, 5, 5, 5, 5, 0, -10,
  -10, 0, 5, 0, 0, 0, 0, -10,
  -20, -10, -10, -5, -5, -10, -10, -20,
];
const PST_KING = [
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -20, -30, -30, -40, -40, -30, -30, -20,
  -10, -20, -20, -20, -20, -20, -20, -10,
  20, 20, 0, 0, 0, 0, 20, 20,
  20, 30, 10, 0, 0, 10, 30, 20,
];
const PST: Record<PieceType, number[]> = {
  P: PST_PAWN, N: PST_KNIGHT, B: PST_BISHOP, R: PST_ROOK, Q: PST_QUEEN, K: PST_KING,
};

/** Static evaluation in centipawns, positive = good for white. */
function evaluate(board: (Piece | null)[]): number {
  let score = 0;
  for (let s = 0; s < 64; s++) {
    const p = board[s];
    if (!p) continue;
    const t = typeOf(p);
    const c = colorOf(p);
    const mat = VALUE[t];
    const pst = PST[t][c === 'w' ? s : 63 - s];
    score += c === 'w' ? mat + pst : -(mat + pst);
  }
  return score;
}

/** Order moves so captures come first — big help for alpha-beta pruning. */
function orderMoves(moves: Move[]): Move[] {
  return moves.slice().sort((a, b) => {
    const av = (a.captured ? VALUE[typeOf(a.captured)] + 10 : 0) + (a.promotion ? VALUE[a.promotion] : 0);
    const bv = (b.captured ? VALUE[typeOf(b.captured)] + 10 : 0) + (b.promotion ? VALUE[b.promotion] : 0);
    return bv - av;
  });
}

const MATE = 100000;

function search(pos: Position, depth: number, alpha: number, beta: number): number {
  if (depth === 0) return pos.turn === 'w' ? evaluate(pos.board) : -evaluate(pos.board);

  const moves = orderMoves(legalMoves(pos));
  if (moves.length === 0) {
    // Checkmate (bad for side to move) or stalemate (draw).
    return inCheck(pos, pos.turn) ? -MATE - depth : 0;
  }

  let best = -Infinity;
  for (const m of moves) {
    const score = -search(applyMove(pos, m), depth - 1, -beta, -alpha);
    if (score > best) best = score;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

/** Pick the best move for the side to move at the given search depth. */
function bestMove(pos: Position, depth: number): Move | null {
  const moves = orderMoves(legalMoves(pos));
  if (moves.length === 0) return null;
  let best = -Infinity;
  const top: Move[] = [];
  for (const m of moves) {
    const score = -search(applyMove(pos, m), depth - 1, -Infinity, Infinity);
    if (score > best + 0.0001) {
      best = score;
      top.length = 0;
      top.push(m);
    } else if (Math.abs(score - best) < 0.0001) {
      top.push(m);
    }
  }
  // Randomise among equally-good moves so the AI isn't perfectly repetitive.
  return top[Math.floor(Math.random() * top.length)];
}

// ── Rendering helpers ──────────────────────────────────────────────────────

const GLYPH: Record<string, string> = {
  wK: '♔', wQ: '♕', wR: '♖', wB: '♗', wN: '♘', wP: '♙',
  bK: '♚', bQ: '♛', bR: '♜', bB: '♝', bN: '♞', bP: '♟',
};

const SQUARE = 48;

type Difficulty = { label: string; depth: number };
const DIFFICULTIES: Difficulty[] = [
  { label: 'Easy', depth: 1 },
  { label: 'Medium', depth: 2 },
  { label: 'Hard', depth: 3 },
];

export type ChessPieceStyle = 'unicode' | 'outlined' | 'filled';

export interface ChessViewSettings {
  pieceStyle: ChessPieceStyle;
  showCoordinates: boolean;
  showLastMove: boolean;
  showLegalHints: boolean;
  showCheck: boolean;
  animations: boolean;
  moveSounds: boolean;
}

export const DEFAULT_CHESS_SETTINGS: ChessViewSettings = {
  pieceStyle: 'unicode',
  showCoordinates: true,
  showLastMove: true,
  showLegalHints: true,
  showCheck: true,
  animations: true,
  moveSounds: false,
};

interface ChessViewProps {
  onClose: () => void;
  settings?: ChessViewSettings;
  standalone?: boolean;
  showHistory?: boolean;
  headerRight?: React.ReactNode;
}

export function ChessView({ onClose, headerRight }: ChessViewProps) {
  const [pos, setPos] = useState<Position>(() => initialPosition());
  const [playerColor, setPlayerColor] = useState<Color>('w');
  const [diffIndex, setDiffIndex] = useState(1);
  const [selected, setSelected] = useState<Square | null>(null);
  const [lastMove, setLastMove] = useState<{ from: Square; to: Square } | null>(null);
  const [thinking, setThinking] = useState(false);
  const [history, setHistory] = useState<Position[]>([]);
  const [captured, setCaptured] = useState<{ w: PieceType[]; b: PieceType[] }>({ w: [], b: [] });

  const legal = useMemo(() => legalMoves(pos), [pos]);
  const check = useMemo(() => inCheck(pos, pos.turn), [pos]);
  const gameOver = legal.length === 0;
  const checkmate = gameOver && check;

  const legalFromSelected = useMemo(
    () => (selected === null ? [] : legal.filter((m) => m.from === selected)),
    [legal, selected],
  );
  const targets = useMemo(() => new Set(legalFromSelected.map((m) => m.to)), [legalFromSelected]);

  const doMove = useCallback(
    (m: Move) => {
      setHistory((h) => [...h, pos]);
      if (m.captured) {
        const capColor = enemy(colorOf(m.piece));
        setCaptured((c) => ({ ...c, [capColor]: [...c[capColor], typeOf(m.captured!)] }));
      }
      setPos(applyMove(pos, m));
      setLastMove({ from: m.from, to: m.to });
      setSelected(null);
    },
    [pos],
  );

  // AI plays whenever it's its turn.
  useEffect(() => {
    if (gameOver || pos.turn === playerColor) return;
    setThinking(true);
    const depth = DIFFICULTIES[diffIndex].depth;
    const id = setTimeout(() => {
      const m = bestMove(pos, depth);
      if (m) doMove(m);
      setThinking(false);
    }, 220);
    return () => clearTimeout(id);
  }, [pos, playerColor, gameOver, diffIndex, doMove]);

  const onSquareClick = useCallback(
    (s: Square) => {
      if (thinking || gameOver || pos.turn !== playerColor) return;
      const p = pos.board[s];
      if (selected !== null && targets.has(s)) {
        // Move (auto-promote to queen; the common choice).
        const candidates = legalFromSelected.filter((m) => m.to === s);
        const move = candidates.find((m) => m.promotion === 'Q') ?? candidates[0];
        doMove(move);
        return;
      }
      if (p && colorOf(p) === playerColor) {
        setSelected(s);
      } else {
        setSelected(null);
      }
    },
    [thinking, gameOver, pos, playerColor, selected, targets, legalFromSelected, doMove],
  );

  const newGame = useCallback((color: Color = playerColor) => {
    setPos(initialPosition());
    setPlayerColor(color);
    setSelected(null);
    setLastMove(null);
    setHistory([]);
    setCaptured({ w: [], b: [] });
    setThinking(false);
  }, [playerColor]);

  const undo = useCallback(() => {
    if (thinking) return;
    setHistory((h) => {
      if (h.length === 0) return h;
      // Undo back to the player's most recent turn (pop AI move + player move).
      let idx = h.length - 1;
      while (idx > 0 && h[idx].turn !== playerColor) idx--;
      setPos(h[idx]);
      setSelected(null);
      setLastMove(null);
      return h.slice(0, idx);
    });
  }, [thinking, playerColor]);

  // ESC closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Render squares from the player's perspective.
  const order = useMemo(() => {
    const arr = Array.from({ length: 64 }, (_, i) => i);
    return playerColor === 'w' ? arr : arr.slice().reverse();
  }, [playerColor]);

  const turnLabel = pos.turn === playerColor ? 'Your move' : 'Thinking…';
  const status = checkmate
    ? pos.turn === playerColor ? 'Checkmate — you lost' : 'Checkmate — you win!'
    : gameOver
      ? 'Stalemate — draw'
      : check
        ? 'Check!'
        : turnLabel;

  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ type: 'spring', stiffness: 500, damping: 35 }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '9px var(--sp-4)',
          borderBottom: '1px solid var(--c-b1)',
        }}
      >
        <Crown size={13} color="var(--muted-foreground)" strokeWidth={2} />
        <span
          style={{
            fontSize: 12,
            fontFamily: 'var(--font-sys)',
            color: 'var(--c-t3)',
            letterSpacing: '-0.01em',
          }}
        >
          Chess
        </span>

        <span
          style={{
            flex: 1,
            fontSize: 11,
            fontFamily: 'var(--font-mono)',
            color: checkmate || check ? 'var(--c-danger, #e5484d)' : 'var(--c-t4)',
          }}
        >
          {status}
        </span>

        {/* Difficulty */}
        <div style={{ display: 'flex', gap: 4 }}>
          {DIFFICULTIES.map((d, i) => (
            <button
              key={d.label}
              onClick={() => setDiffIndex(i)}
              style={{
                background: i === diffIndex ? 'var(--accent)' : 'var(--c-badge-bg)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--r-sm)',
                fontFamily: 'var(--font-mono)',
                fontSize: 10,
                padding: '3px 8px',
                cursor: 'pointer',
                color: i === diffIndex ? 'var(--c-t1)' : 'var(--c-t5)',
              }}
            >
              {d.label}
            </button>
          ))}
        </div>

        <button onClick={undo} disabled={history.length === 0} title="Undo" style={iconBtn(history.length === 0)}>
          <RotateCcw size={12} strokeWidth={2} />
        </button>
        <button onClick={() => newGame(playerColor === 'w' ? 'b' : 'w')} title="New game, switch sides" style={iconBtn(false)}>
          <Repeat size={12} strokeWidth={2} />
        </button>

        {headerRight}

        <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--c-t6)' }}>ESC to close</span>
      </div>

      {/* Captured by player (opponent's lost pieces) */}
      <CapturedRow pieces={captured[enemy(playerColor)]} color={enemy(playerColor)} />

      {/* Board */}
      <div style={{ display: 'flex', justifyContent: 'center', padding: 'var(--sp-3) var(--sp-4)' }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(8, ${SQUARE}px)`,
            gridTemplateRows: `repeat(8, ${SQUARE}px)`,
            border: '1px solid var(--c-b1)',
            borderRadius: 'var(--r-sm)',
            overflow: 'hidden',
            boxShadow: '0 6px 24px rgba(0,0,0,0.35)',
          }}
        >
          {order.map((s) => {
            const p = pos.board[s];
            const dark = (fileOf(s) + rankOf(s)) % 2 === 1;
            const isSelected = selected === s;
            const isTarget = targets.has(s);
            const isCapture = isTarget && !!p;
            const isLast = lastMove && (lastMove.from === s || lastMove.to === s);
            const isCheckedKing = check && p === pos.turn + 'K';

            let bg = dark ? '#6b7280' : '#cbd5e1';
            if (isLast) bg = dark ? '#7c7a3f' : '#d6d488';
            if (isCheckedKing) bg = '#e0696b';

            return (
              <div
                key={s}
                onClick={() => onSquareClick(s)}
                style={{
                  position: 'relative',
                  width: SQUARE,
                  height: SQUARE,
                  background: bg,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: pos.turn === playerColor && !gameOver ? 'pointer' : 'default',
                  userSelect: 'none',
                  outline: isSelected ? '3px solid var(--accent)' : 'none',
                  outlineOffset: -3,
                }}
              >
                {p && (
                  <span
                    style={{
                      fontSize: 34,
                      lineHeight: 1,
                      color: colorOf(p) === 'w' ? '#f8fafc' : '#0f172a',
                      textShadow: colorOf(p) === 'w' ? '0 1px 2px rgba(0,0,0,0.45)' : '0 1px 1px rgba(255,255,255,0.2)',
                      pointerEvents: 'none',
                    }}
                  >
                    {GLYPH[p]}
                  </span>
                )}
                {/* Legal-move indicator */}
                {isTarget && !isCapture && (
                  <span
                    style={{
                      position: 'absolute',
                      width: 14,
                      height: 14,
                      borderRadius: '50%',
                      background: 'rgba(15,23,42,0.4)',
                      pointerEvents: 'none',
                    }}
                  />
                )}
                {isCapture && (
                  <span
                    style={{
                      position: 'absolute',
                      inset: 3,
                      borderRadius: '50%',
                      border: '3px solid rgba(15,23,42,0.45)',
                      pointerEvents: 'none',
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Captured by opponent (player's lost pieces) */}
      <CapturedRow pieces={captured[playerColor]} color={playerColor} />

      {/* Footer / game over actions */}
      {gameOver && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 8, padding: '0 0 var(--sp-3)' }}>
          <button onClick={() => newGame('w')} style={textBtn(false)}>play white</button>
          <button onClick={() => newGame('b')} style={textBtn(false)}>play black</button>
        </div>
      )}
    </motion.div>
  );
}

function CapturedRow({ pieces, color }: { pieces: PieceType[]; color: Color }) {
  if (pieces.length === 0) return <div style={{ height: 20 }} />;
  const sorted = pieces.slice().sort((a, b) => VALUE[b] - VALUE[a]);
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        height: 20,
        padding: '0 var(--sp-4)',
        justifyContent: 'center',
      }}
    >
      {sorted.map((t, i) => (
        <span
          key={i}
          style={{
            fontSize: 16,
            lineHeight: 1,
            color: color === 'w' ? '#cbd5e1' : '#475569',
          }}
        >
          {GLYPH[color + t]}
        </span>
      ))}
    </div>
  );
}

function iconBtn(disabled: boolean): React.CSSProperties {
  return {
    background: 'var(--c-badge-bg)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--r-sm)',
    width: 22,
    height: 22,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: disabled ? 'default' : 'pointer',
    color: disabled ? 'var(--c-t6)' : 'var(--c-t3)',
    opacity: disabled ? 0.4 : 1,
  };
}

function textBtn(muted: boolean): React.CSSProperties {
  return {
    background: 'var(--accent)',
    border: '1px solid var(--border)',
    color: muted ? 'var(--muted-foreground)' : 'var(--c-t2)',
    cursor: 'pointer',
    fontFamily: 'var(--font-mono)',
    fontSize: 11,
    padding: '4px 14px',
    borderRadius: 'var(--r-sm)',
  };
}
