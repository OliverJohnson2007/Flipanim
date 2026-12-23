/**
 * Windows 95 Flipbook Studio
 * Faithful 1995 desktop recreation with frame-by-frame animation engine,
 * filmstrip timeline, onion skinning, Web Audio retro sounds, and GIF/WebM export.
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { soundFx } from './utils/soundEffects';
import { createGifBlob, createWebmBlob } from './utils/gifEncoder';
import { drawBouncingBall, drawStickman } from './utils/presets';
import {
  floodFill,
  ToolType,
  drawGhostStrokes,
  extractConnectedObject,
  findAllArtworkBounds,
  RectBounds,
} from './utils/canvasTools';
import { generateStandaloneHtml } from './utils/standaloneHtml';
import { BrushStyle, applyBrushStroke, BrushState } from './utils/brushEngine';

interface FrameItem {
  id: string;
  canvas: HTMLCanvasElement;
  thumbnail: string;
  undoStack: ImageData[];
  redoStack: ImageData[];
}

const CANVAS_WIDTH = 640;
const CANVAS_HEIGHT = 480;

// Classic 28-color Windows 95 palette
const WIN95_PALETTE = [
  '#000000', '#808080', '#800000', '#808000', '#008000', '#008080', '#000080', '#800080',
  '#808040', '#004040', '#0080ff', '#004080', '#8000ff', '#804000',
  '#ffffff', '#c0c0c0', '#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff',
  '#ffff80', '#00ff80', '#80ffff', '#7f7fff', '#ff0080', '#ff8040',
];

// Authentic Windows 95 Pink-and-Blue Beveled Rubber Eraser Icon
function RubberIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0"
    >
      {/* Drop shadow */}
      <path d="M4 16L15 16L17 14L6 14Z" fill="#888888" />
      {/* Pink rubber top facet (highlight) */}
      <polygon points="3,12 8,7 13,7 8,12" fill="#ffaec0" />
      {/* Pink rubber front beveled face */}
      <polygon points="3,12 8,12 6,15 1,15" fill="#ff4d73" stroke="#000000" strokeWidth="0.8" />
      {/* Pink rubber main side */}
      <polygon points="8,12 13,7 16,10 11,15" fill="#ff6b8b" stroke="#000000" strokeWidth="0.8" />
      {/* Blue sleeve / cardboard sleeve */}
      <polygon points="7,13 12,8 15,11 10,16" fill="#2563eb" stroke="#000000" strokeWidth="0.8" />
      {/* White cardboard sleeve stripe */}
      <polygon points="8.5,14.5 13.5,9.5 14.2,10.2 9.2,15.2" fill="#ffffff" />
      {/* Rubber outline border */}
      <path d="M3 12L8 7L13 7L16 10L10 16L6 15L1 15L3 12Z" stroke="#000000" strokeWidth="1" strokeLinejoin="round" />
    </svg>
  );
}

export default function App() {
  // Desktop & Window state
  const [isMaximized, setIsMaximized] = useState(true);
  const [isWindowActive, setIsWindowActive] = useState(true);
  const [windowPos, setWindowPos] = useState({ x: 16, y: 12 });
  const [isDraggingWindow, setIsDraggingWindow] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });

  // Start Menu & Menus
  const [startMenuOpen, setStartMenuOpen] = useState(false);
  const [activeMenu, setActiveMenu] = useState<string | null>(null);

  // Time & Audio
  const [clockStr, setClockStr] = useState('');
  const [isMuted, setIsMuted] = useState(false);

  // Animation & Timeline state
  const [frames, setFrames] = useState<FrameItem[]>([]);
  const [activeFrameIndex, setActiveFrameIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLooping, setIsLooping] = useState(true);
  const [fps, setFps] = useState(10);

  // Onion skinning
  const [onionSkinEnabled, setOnionSkinEnabled] = useState(true);
  const [showNextGhost, setShowNextGhost] = useState(false);
  const [onionOpacity, setOnionOpacity] = useState(0.35);

  // Tools, Brush Styles & Colors
  const [tool, setTool] = useState<ToolType>('brush');
  const [brushStyle, setBrushStyle] = useState<BrushStyle>('round');
  const [brushSize, setBrushSize] = useState(4);
  const [primaryColor, setPrimaryColor] = useState('#000000');
  const [secondaryColor, setSecondaryColor] = useState('#ffffff');
  const [fillShape, setFillShape] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [showGrid, setShowGrid] = useState(false);
  const [showCrtScanlines, setShowCrtScanlines] = useState(false);
  const [canvasBgColor, setCanvasBgColor] = useState('#ffffff');

  // Status bar readout, eyedropper loupe & retro notice dialog
  const [mouseCoords, setMouseCoords] = useState<{ x: number; y: number } | null>(null);
  const [pickerHover, setPickerHover] = useState<{ x: number; y: number; hex: string } | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  // Hand Tool (Select & Move) state
  const [handSelectMode, setHandSelectMode] = useState<'object' | 'area'>('object');
  const [selection, setSelection] = useState<{
    isActive: boolean;
    x: number;
    y: number;
    width: number;
    height: number;
    floatingCanvas: HTMLCanvasElement | null;
    baseSnapshot: ImageData | null;
  }>({
    isActive: false,
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    floatingCanvas: null,
    baseSnapshot: null,
  });
  const selectionRef = useRef(selection);
  selectionRef.current = selection;

  const [marqueeRect, setMarqueeRect] = useState<RectBounds | null>(null);
  const isMovingSelectionRef = useRef(false);
  const moveStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const initialSelectionPosRef = useRef<{ x: number; y: number } | null>(null);

  // Dialogs
  const [newCanvasDialogOpen, setNewCanvasDialogOpen] = useState(false);
  const [newCanvasBg, setNewCanvasBg] = useState<string>('#ffffff');
  const [newCanvasFramesCount, setNewCanvasFramesCount] = useState<number>(1);
  const [aboutDialogOpen, setAboutDialogOpen] = useState(false);
  const [helpDialogOpen, setHelpDialogOpen] = useState(false);
  const [shortcutsDialogOpen, setShortcutsDialogOpen] = useState(false);
  const [exportState, setExportState] = useState<{
    open: boolean;
    format: 'gif' | 'webm';
    progress: number;
    currentFrame: number;
    totalFrames: number;
    completed: boolean;
  }>({
    open: false,
    format: 'gif',
    progress: 0,
    currentFrame: 0,
    totalFrames: 0,
    completed: false,
  });

  // Canvas Refs
  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const onionCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Drawing state refs
  const isDrawingRef = useRef(false);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const snapshotRef = useRef<ImageData | null>(null);
  const playTimerRef = useRef<number | null>(null);
  const brushStateRef = useRef<BrushState>({ hue: 0, distance: 0, stepCount: 0 });
  const framesRef = useRef<FrameItem[]>([]);
  framesRef.current = frames;

  // Helper to create empty frame canvas
  const createEmptyCanvas = useCallback((bgOverride?: string) => {
    const c = document.createElement('canvas');
    c.width = CANVAS_WIDTH;
    c.height = CANVAS_HEIGHT;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = bgOverride ?? canvasBgColor;
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    }
    return c;
  }, [canvasBgColor]);

  // Sync main canvas with active frame
  const syncActiveFrameToCanvas = useCallback((frameIdx: number, frameList?: FrameItem[]) => {
    const list = frameList || framesRef.current;
    if (!mainCanvasRef.current || !list[frameIdx]) return;
    const ctx = mainCanvasRef.current.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.drawImage(list[frameIdx].canvas, 0, 0);
  }, []);

  // Update thumbnail of active frame
  const updateActiveThumbnail = useCallback(() => {
    const list = framesRef.current;
    if (!mainCanvasRef.current || !list[activeFrameIndex]) return;
    const thumbData = mainCanvasRef.current.toDataURL('image/png');
    const activeFrame = list[activeFrameIndex];
    const frameCtx = activeFrame.canvas.getContext('2d');
    if (frameCtx) {
      frameCtx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      frameCtx.drawImage(mainCanvasRef.current, 0, 0);
    }

    setFrames((prev) => {
      const updated = [...prev];
      if (updated[activeFrameIndex]) {
        updated[activeFrameIndex] = {
          ...updated[activeFrameIndex],
          thumbnail: thumbData,
        };
      }
      return updated;
    });
  }, [activeFrameIndex]);

  // Render Onion Skin
  const renderOnionSkin = useCallback(() => {
    if (!onionCanvasRef.current) return;
    const ctx = onionCanvasRef.current.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    const list = framesRef.current;
    if (!onionSkinEnabled || isPlaying || list.length <= 1) return;

    // Previous frame ghost (red-tinted ghost strokes: #e74c3c)
    const prevIdx = activeFrameIndex > 0 ? activeFrameIndex - 1 : (isLooping ? list.length - 1 : -1);
    if (prevIdx >= 0 && list[prevIdx]) {
      drawGhostStrokes(ctx, list[prevIdx].canvas, 235, 45, 45, onionOpacity, CANVAS_WIDTH, CANVAS_HEIGHT, canvasBgColor);
    }

    // Next frame ghost (cyan-blue tinted ghost strokes: #3498db)
    if (showNextGhost) {
      const nextIdx = activeFrameIndex < list.length - 1 ? activeFrameIndex + 1 : (isLooping ? 0 : -1);
      if (nextIdx >= 0 && nextIdx !== prevIdx && list[nextIdx]) {
        drawGhostStrokes(ctx, list[nextIdx].canvas, 45, 130, 235, onionOpacity * 0.85, CANVAS_WIDTH, CANVAS_HEIGHT, canvasBgColor);
      }
    }
  }, [onionSkinEnabled, isPlaying, activeFrameIndex, isLooping, onionOpacity, showNextGhost, frames, canvasBgColor]);

  // Load demo animation preset
  const loadPreset = useCallback((presetType: 'ball' | 'stickman') => {
    soundFx.playClick();
    setCanvasBgColor('#ffffff');
    setIsWindowActive(true);
    const count = 8;
    const newFrames: FrameItem[] = [];

    for (let i = 0; i < count; i++) {
      const c = createEmptyCanvas('#ffffff');
      const ctx = c.getContext('2d');
      if (ctx) {
        if (presetType === 'ball') {
          drawBouncingBall(i, ctx, CANVAS_WIDTH, CANVAS_HEIGHT);
        } else {
          drawStickman(i, ctx, CANVAS_WIDTH, CANVAS_HEIGHT);
        }
      }

      newFrames.push({
        id: `frame_${Date.now()}_${i}`,
        canvas: c,
        thumbnail: c.toDataURL('image/png'),
        undoStack: [],
        redoStack: [],
      });
    }

    framesRef.current = newFrames;
    setFrames(newFrames);
    setActiveFrameIndex(0);
    syncActiveFrameToCanvas(0, newFrames);
    soundFx.playAddFrame();
  }, [createEmptyCanvas, syncActiveFrameToCanvas]);

  // Initial startup: build default bouncing ball demo + setup chime (runs ONCE on mount)
  useEffect(() => {
    loadPreset('ball');

    const handleInitialChime = () => {
      soundFx.playStartupChime();
      window.removeEventListener('pointerdown', handleInitialChime);
    };
    window.addEventListener('pointerdown', handleInitialChime, { once: true });

    return () => {
      window.removeEventListener('pointerdown', handleInitialChime);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Real-time taskbar clock
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClockStr(now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
    };
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, []);

  // Update onion skin when dependencies change
  useEffect(() => {
    renderOnionSkin();
  }, [renderOnionSkin]);

  // Render zoomed 9x9 pixel loupe when Eyedropper hovers over the canvas
  useEffect(() => {
    if (tool !== 'picker' || !pickerHover || !mainCanvasRef.current || !loupeCanvasRef.current) return;
    const srcCtx = mainCanvasRef.current.getContext('2d');
    const dstCtx = loupeCanvasRef.current.getContext('2d');
    if (!srcCtx || !dstCtx) return;

    const grid = 9;
    const half = 4;
    const cell = 11; // 9 * 11 = 99px

    const minX = Math.max(0, pickerHover.x - half);
    const minY = Math.max(0, pickerHover.y - half);
    const maxX = Math.min(CANVAS_WIDTH - 1, pickerHover.x + half);
    const maxY = Math.min(CANVAS_HEIGHT - 1, pickerHover.y + half);
    const patchW = maxX - minX + 1;
    const patchH = maxY - minY + 1;
    const patch = patchW > 0 && patchH > 0 ? srcCtx.getImageData(minX, minY, patchW, patchH).data : null;

    dstCtx.clearRect(0, 0, grid * cell, grid * cell);

    for (let row = 0; row < grid; row++) {
      for (let col = 0; col < grid; col++) {
        const px = pickerHover.x + (col - half);
        const py = pickerHover.y + (row - half);
        if (patch && px >= minX && px <= maxX && py >= minY && py <= maxY) {
          const idx = ((py - minY) * patchW + (px - minX)) * 4;
          dstCtx.fillStyle = `rgb(${patch[idx]}, ${patch[idx + 1]}, ${patch[idx + 2]})`;
        } else {
          // Out-of-bounds checkerboard
          dstCtx.fillStyle = (row + col) % 2 === 0 ? '#a0a0a0' : '#707070';
        }
        dstCtx.fillRect(col * cell, row * cell, cell, cell);
      }
    }

    // Crisp pixel grid lines
    dstCtx.strokeStyle = 'rgba(0, 0, 0, 0.18)';
    dstCtx.lineWidth = 1;
    for (let i = 1; i < grid; i++) {
      const pos = i * cell + 0.5;
      dstCtx.beginPath();
      dstCtx.moveTo(pos, 0);
      dstCtx.lineTo(pos, grid * cell);
      dstCtx.stroke();
      dstCtx.beginPath();
      dstCtx.moveTo(0, pos);
      dstCtx.lineTo(grid * cell, pos);
      dstCtx.stroke();
    }

    // Center target pixel highlight (black outer + white inner)
    const cx = half * cell;
    const cy = half * cell;
    dstCtx.strokeStyle = '#000000';
    dstCtx.lineWidth = 1;
    dstCtx.strokeRect(cx + 0.5, cy + 0.5, cell - 1, cell - 1);
    dstCtx.strokeStyle = '#ffffff';
    dstCtx.strokeRect(cx + 1.5, cy + 1.5, cell - 3, cell - 3);
  }, [tool, pickerHover]);

  // Playback loop
  useEffect(() => {
    if (!isPlaying || frames.length === 0) {
      if (playTimerRef.current) {
        clearInterval(playTimerRef.current);
        playTimerRef.current = null;
      }
      return;
    }

    const interval = 1000 / fps;
    playTimerRef.current = window.setInterval(() => {
      setActiveFrameIndex((prev) => {
        const next = prev + 1;
        if (next >= frames.length) {
          if (!isLooping) {
            setIsPlaying(false);
            return prev;
          }
          return 0;
        }
        return next;
      });
      soundFx.playTick();
    }, interval);

    return () => {
      if (playTimerRef.current) {
        clearInterval(playTimerRef.current);
        playTimerRef.current = null;
      }
    };
  }, [isPlaying, fps, frames.length, isLooping]);

  // Sync canvas on active frame index change
  useEffect(() => {
    syncActiveFrameToCanvas(activeFrameIndex);
  }, [activeFrameIndex, syncActiveFrameToCanvas]);

  // Push undo snapshot before drawing changes
  const saveUndoSnapshot = useCallback(() => {
    if (!mainCanvasRef.current || !frames[activeFrameIndex]) return;
    const ctx = mainCanvasRef.current.getContext('2d');
    if (!ctx) return;
    const snapshot = ctx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    setFrames((prev) => {
      const updated = [...prev];
      const cur = updated[activeFrameIndex];
      if (cur) {
        const stack = [...cur.undoStack, snapshot];
        if (stack.length > 25) stack.shift();
        updated[activeFrameIndex] = {
          ...cur,
          undoStack: stack,
          redoStack: [],
        };
      }
      return updated;
    });
  }, [activeFrameIndex, frames]);

  // Commit floating hand selection onto canvas
  const commitSelection = useCallback(() => {
    const sel = selectionRef.current;
    if (!sel.isActive) return;
    if (sel.floatingCanvas && mainCanvasRef.current) {
      const ctx = mainCanvasRef.current.getContext('2d');
      if (ctx) {
        if (sel.baseSnapshot) {
          ctx.putImageData(sel.baseSnapshot, 0, 0);
        }
        ctx.drawImage(sel.floatingCanvas, sel.x, sel.y);
      }
    }
    setSelection({
      isActive: false,
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      floatingCanvas: null,
      baseSnapshot: null,
    });
    updateActiveThumbnail();
    renderOnionSkin();
  }, [renderOnionSkin, updateActiveThumbnail]);

  // Delete selected object
  const handleDeleteSelection = useCallback(() => {
    const sel = selectionRef.current;
    if (!sel.isActive) return;
    soundFx.playDeleteFrame();
    setSelection({
      isActive: false,
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      floatingCanvas: null,
      baseSnapshot: null,
    });
    updateActiveThumbnail();
    renderOnionSkin();
  }, [renderOnionSkin, updateActiveThumbnail]);

  // Nudge selection with arrow keys
  const handleNudgeSelection = useCallback((key: string, step: number) => {
    const sel = selectionRef.current;
    if (!sel.isActive || !sel.floatingCanvas || !mainCanvasRef.current) return;
    const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
    const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
    const nextX = sel.x + dx;
    const nextY = sel.y + dy;

    const ctx = mainCanvasRef.current.getContext('2d');
    if (ctx && sel.baseSnapshot) {
      ctx.putImageData(sel.baseSnapshot, 0, 0);
      ctx.drawImage(sel.floatingCanvas, nextX, nextY);
    }

    setSelection((prev) => ({
      ...prev,
      x: nextX,
      y: nextY,
    }));
    updateActiveThumbnail();
  }, [updateActiveThumbnail]);

  // Select all drawn artwork on the current frame
  const handleSelectAll = useCallback(() => {
    if (!mainCanvasRef.current) return;
    const ctx = mainCanvasRef.current.getContext('2d');
    if (!ctx) return;
    if (selectionRef.current.isActive) {
      commitSelection();
    }
    const bounds = findAllArtworkBounds(ctx, CANVAS_WIDTH, CANVAS_HEIGHT, canvasBgColor);
    if (!bounds) return;

    saveUndoSnapshot();
    const floatCanvas = document.createElement('canvas');
    floatCanvas.width = bounds.width;
    floatCanvas.height = bounds.height;
    const fCtx = floatCanvas.getContext('2d');
    if (!fCtx) return;

    fCtx.drawImage(mainCanvasRef.current, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);
    ctx.fillStyle = canvasBgColor;
    ctx.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
    const baseSnap = ctx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.drawImage(floatCanvas, bounds.x, bounds.y);

    setTool('hand');
    setSelection({
      isActive: true,
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      floatingCanvas: floatCanvas,
      baseSnapshot: baseSnap,
    });
    soundFx.playClick();
  }, [commitSelection, saveUndoSnapshot, canvasBgColor]);

  // Helper to switch tool with selection auto-commit
  const changeTool = useCallback((newTool: ToolType) => {
    if (tool !== newTool && selectionRef.current.isActive) {
      commitSelection();
    }
    if (newTool !== 'picker') {
      setPickerHover(null);
    }
    soundFx.playClick();
    setTool(newTool);
  }, [tool, commitSelection]);

  // Undo Handler
  const handleUndo = useCallback(() => {
    soundFx.playClick();
    if (selectionRef.current.isActive) {
      commitSelection();
    }
    if (!mainCanvasRef.current || !frames[activeFrameIndex]) return;
    const cur = frames[activeFrameIndex];
    if (cur.undoStack.length === 0) return;

    const ctx = mainCanvasRef.current.getContext('2d');
    if (!ctx) return;
    const currentState = ctx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    const prevUndo = [...cur.undoStack];
    const previousState = prevUndo.pop();
    if (!previousState) return;

    ctx.putImageData(previousState, 0, 0);

    setFrames((prevList) => {
      const list = [...prevList];
      list[activeFrameIndex] = {
        ...cur,
        undoStack: prevUndo,
        redoStack: [...cur.redoStack, currentState],
      };
      return list;
    });

    updateActiveThumbnail();
  }, [activeFrameIndex, frames, updateActiveThumbnail]);

  // Redo Handler
  const handleRedo = useCallback(() => {
    soundFx.playClick();
    if (selectionRef.current.isActive) {
      commitSelection();
    }
    if (!mainCanvasRef.current || !frames[activeFrameIndex]) return;
    const cur = frames[activeFrameIndex];
    if (cur.redoStack.length === 0) return;

    const ctx = mainCanvasRef.current.getContext('2d');
    if (!ctx) return;
    const currentState = ctx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    const prevRedo = [...cur.redoStack];
    const nextState = prevRedo.pop();
    if (!nextState) return;

    ctx.putImageData(nextState, 0, 0);

    setFrames((prevList) => {
      const list = [...prevList];
      list[activeFrameIndex] = {
        ...cur,
        undoStack: [...cur.undoStack, currentState],
        redoStack: prevRedo,
      };
      return list;
    });

    updateActiveThumbnail();
  }, [activeFrameIndex, frames, updateActiveThumbnail, commitSelection]);

  // Create a brand new blank animation canvas
  const handleCreateNewCanvas = useCallback((bgColor: string = '#ffffff', count: number = 1) => {
    soundFx.playClick();
    if (isPlaying) setIsPlaying(false);
    setCanvasBgColor(bgColor);

    const safeCount = Math.max(1, Math.min(32, count));
    const newFrames: FrameItem[] = [];

    for (let i = 0; i < safeCount; i++) {
      const c = document.createElement('canvas');
      c.width = CANVAS_WIDTH;
      c.height = CANVAS_HEIGHT;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      }
      newFrames.push({
        id: `frame_${Date.now()}_${i}`,
        canvas: c,
        thumbnail: c.toDataURL('image/png'),
        undoStack: [],
        redoStack: [],
      });
    }

    framesRef.current = newFrames;
    setFrames(newFrames);
    setActiveFrameIndex(0);
    syncActiveFrameToCanvas(0, newFrames);
    soundFx.playAddFrame();
    setNewCanvasDialogOpen(false);
  }, [isPlaying, syncActiveFrameToCanvas]);

  // Frame operations
  const handleAddFrame = useCallback(() => {
    soundFx.playAddFrame();
    const newCanvas = createEmptyCanvas();
    const newFrame: FrameItem = {
      id: `frame_${Date.now()}_${Math.random()}`,
      canvas: newCanvas,
      thumbnail: newCanvas.toDataURL('image/png'),
      undoStack: [],
      redoStack: [],
    };

    setFrames((prev) => {
      const nextList = [...prev];
      nextList.splice(activeFrameIndex + 1, 0, newFrame);
      return nextList;
    });
    setActiveFrameIndex((idx) => idx + 1);
  }, [activeFrameIndex, createEmptyCanvas]);

  const handleDuplicateFrame = useCallback(() => {
    if (!frames[activeFrameIndex]) return;
    soundFx.playAddFrame();
    const current = frames[activeFrameIndex];
    const newCanvas = createEmptyCanvas();
    const ctx = newCanvas.getContext('2d');
    if (ctx) ctx.drawImage(current.canvas, 0, 0);

    const newFrame: FrameItem = {
      id: `frame_${Date.now()}_${Math.random()}`,
      canvas: newCanvas,
      thumbnail: newCanvas.toDataURL('image/png'),
      undoStack: [],
      redoStack: [],
    };

    setFrames((prev) => {
      const nextList = [...prev];
      nextList.splice(activeFrameIndex + 1, 0, newFrame);
      return nextList;
    });
    setActiveFrameIndex((idx) => idx + 1);
  }, [activeFrameIndex, frames, createEmptyCanvas]);

  const handleDeleteFrame = useCallback(() => {
    if (frames.length <= 1) {
      soundFx.playDing();
      return;
    }
    soundFx.playDeleteFrame();

    setFrames((prev) => {
      return prev.filter((_, i) => i !== activeFrameIndex);
    });

    setActiveFrameIndex((idx) => Math.max(0, Math.min(idx, frames.length - 2)));
  }, [activeFrameIndex, frames.length]);

  const handleMoveFrame = useCallback((direction: 'left' | 'right') => {
    soundFx.playClick();
    if (direction === 'left' && activeFrameIndex === 0) return;
    if (direction === 'right' && activeFrameIndex === frames.length - 1) return;

    const targetIdx = direction === 'left' ? activeFrameIndex - 1 : activeFrameIndex + 1;

    setFrames((prev) => {
      const nextList = [...prev];
      const temp = nextList[activeFrameIndex];
      nextList[activeFrameIndex] = nextList[targetIdx];
      nextList[targetIdx] = temp;
      return nextList;
    });

    setActiveFrameIndex(targetIdx);
  }, [activeFrameIndex, frames.length]);

  const handleClearFrame = useCallback(() => {
    soundFx.playClick();
    if (!mainCanvasRef.current) return;
    saveUndoSnapshot();
    const ctx = mainCanvasRef.current.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = canvasBgColor;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    updateActiveThumbnail();
  }, [saveUndoSnapshot, updateActiveThumbnail, canvasBgColor]);

  // Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        handleSelectAll();
      } else if (e.key === 'Enter' || e.key === 'Escape') {
        if (selectionRef.current.isActive) {
          e.preventDefault();
          commitSelection();
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectionRef.current.isActive) {
          e.preventDefault();
          handleDeleteSelection();
        }
      } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        if (selectionRef.current.isActive) {
          e.preventDefault();
          handleNudgeSelection(e.key, e.shiftKey ? 5 : 1);
        }
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (selectionRef.current.isActive) {
          commitSelection();
        }
        setIsPlaying((p) => !p);
        soundFx.playClick();
      } else if (e.key === '[') {
        e.preventDefault();
        if (selectionRef.current.isActive) commitSelection();
        setActiveFrameIndex((idx) => Math.max(0, idx - 1));
        soundFx.playClick();
      } else if (e.key === ']') {
        e.preventDefault();
        if (selectionRef.current.isActive) commitSelection();
        setActiveFrameIndex((idx) => Math.min(frames.length - 1, idx + 1));
        soundFx.playClick();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        soundFx.playClick();
        if (selectionRef.current.isActive) commitSelection();
        setNewCanvasDialogOpen(true);
      } else if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        if (selectionRef.current.isActive) commitSelection();
        handleAddFrame();
      } else if (e.key.toLowerCase() === 'd') {
        e.preventDefault();
        if (selectionRef.current.isActive) commitSelection();
        handleDuplicateFrame();
      } else if (e.key.toLowerCase() === 'b') {
        changeTool('brush');
      } else if (e.key.toLowerCase() === 'e') {
        changeTool('eraser');
      } else if (e.key.toLowerCase() === 'h' || e.key.toLowerCase() === 'm') {
        changeTool('hand');
      } else if (e.key.toLowerCase() === 'o') {
        setOnionSkinEnabled((o) => !o);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    handleUndo,
    handleRedo,
    frames.length,
    handleSelectAll,
    commitSelection,
    handleDeleteSelection,
    handleNudgeSelection,
    changeTool,
    handleAddFrame,
    handleDuplicateFrame,
  ]);

  // Pointer drawing handlers
  const getCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = mainCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? CANVAS_WIDTH / rect.width : 1;
    const scaleY = rect.height > 0 ? CANVAS_HEIGHT / rect.height : 1;
    return {
      x: Math.round((e.clientX - rect.left) * scaleX),
      y: Math.round((e.clientY - rect.top) * scaleY),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isPlaying) {
      setIsPlaying(false);
    }
    const canvas = mainCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore pointer capture errors
    }

    const coords = getCanvasCoords(e);

    // Hand Tool (Select & Move)
    if (tool === 'hand') {
      const sel = selectionRef.current;
      if (sel.isActive) {
        const isInside =
          coords.x >= sel.x &&
          coords.x <= sel.x + sel.width &&
          coords.y >= sel.y &&
          coords.y <= sel.y + sel.height;

        if (isInside) {
          isMovingSelectionRef.current = true;
          moveStartPosRef.current = coords;
          initialSelectionPosRef.current = { x: sel.x, y: sel.y };
          return;
        } else {
          commitSelection();
        }
      }

      isDrawingRef.current = true;
      startPosRef.current = coords;
      setMarqueeRect({ x: coords.x, y: coords.y, width: 0, height: 0 });
      return;
    }

    // Eyedropper tool
    if (tool === 'picker') {
      const cx = Math.max(0, Math.min(CANVAS_WIDTH - 1, coords.x));
      const cy = Math.max(0, Math.min(CANVAS_HEIGHT - 1, coords.y));
      const pixel = ctx.getImageData(cx, cy, 1, 1).data;
      const hex = `#${((1 << 24) + (pixel[0] << 16) + (pixel[1] << 8) + pixel[2]).toString(16).slice(1)}`;
      if (e.button === 2) {
        setSecondaryColor(hex);
      } else {
        setPrimaryColor(hex);
      }
      setPickerHover(null);
      changeTool('brush');
      soundFx.playClick();
      return;
    }

    // Bucket fill tool
    if (tool === 'bucket') {
      saveUndoSnapshot();
      const color = e.button === 2 ? secondaryColor : primaryColor;
      floodFill(ctx, coords.x, coords.y, color, CANVAS_WIDTH, CANVAS_HEIGHT);
      updateActiveThumbnail();
      soundFx.playClick();
      return;
    }

    saveUndoSnapshot();

    isDrawingRef.current = true;
    startPosRef.current = coords;
    lastPointRef.current = coords;
    snapshotRef.current = ctx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    const color = e.button === 2 ? secondaryColor : primaryColor;

    if (tool === 'brush') {
      applyBrushStroke(ctx, coords, coords, brushStyle, brushSize, color, brushStateRef.current);
    } else if (tool === 'eraser') {
      ctx.beginPath();
      ctx.arc(coords.x, coords.y, brushSize, 0, Math.PI * 2);
      ctx.fillStyle = canvasBgColor;
      ctx.fill();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const coords = getCanvasCoords(e);
    setMouseCoords(coords);

    if (tool === 'picker' && mainCanvasRef.current) {
      const ctx = mainCanvasRef.current.getContext('2d');
      if (ctx) {
        const cx = Math.max(0, Math.min(CANVAS_WIDTH - 1, coords.x));
        const cy = Math.max(0, Math.min(CANVAS_HEIGHT - 1, coords.y));
        const pixel = ctx.getImageData(cx, cy, 1, 1).data;
        const hex = `#${((1 << 24) + (pixel[0] << 16) + (pixel[1] << 8) + pixel[2]).toString(16).slice(1)}`;
        setPickerHover({ x: cx, y: cy, hex });
      }
      return;
    }

    if (tool === 'hand') {
      if (
        isMovingSelectionRef.current &&
        moveStartPosRef.current &&
        initialSelectionPosRef.current &&
        selectionRef.current.floatingCanvas
      ) {
        const dx = coords.x - moveStartPosRef.current.x;
        const dy = coords.y - moveStartPosRef.current.y;
        const nextX = Math.round(initialSelectionPosRef.current.x + dx);
        const nextY = Math.round(initialSelectionPosRef.current.y + dy);

        setSelection((prev) => ({ ...prev, x: nextX, y: nextY }));

        const ctx = mainCanvasRef.current?.getContext('2d');
        if (ctx && selectionRef.current.baseSnapshot && selectionRef.current.floatingCanvas) {
          ctx.putImageData(selectionRef.current.baseSnapshot, 0, 0);
          ctx.drawImage(selectionRef.current.floatingCanvas, nextX, nextY);
        }
        return;
      }

      if (isDrawingRef.current && startPosRef.current) {
        const minX = Math.min(startPosRef.current.x, coords.x);
        const minY = Math.min(startPosRef.current.y, coords.y);
        const w = Math.abs(coords.x - startPosRef.current.x);
        const h = Math.abs(coords.y - startPosRef.current.y);
        setMarqueeRect({ x: minX, y: minY, width: w, height: h });
        return;
      }
      return;
    }

    if (!isDrawingRef.current || !mainCanvasRef.current) return;
    const ctx = mainCanvasRef.current.getContext('2d');
    if (!ctx) return;

    const color = e.buttons === 2 ? secondaryColor : primaryColor;

    if (tool === 'brush') {
      applyBrushStroke(
        ctx,
        lastPointRef.current || coords,
        coords,
        brushStyle,
        brushSize,
        color,
        brushStateRef.current
      );
      lastPointRef.current = coords;
    } else if (tool === 'eraser') {
      ctx.beginPath();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = brushSize * 2;
      ctx.strokeStyle = canvasBgColor;
      ctx.moveTo(lastPointRef.current ? lastPointRef.current.x : coords.x, lastPointRef.current ? lastPointRef.current.y : coords.y);
      ctx.lineTo(coords.x, coords.y);
      ctx.stroke();
      lastPointRef.current = coords;
    } else if (snapshotRef.current && startPosRef.current) {
      ctx.putImageData(snapshotRef.current, 0, 0);
      const start = startPosRef.current;
      ctx.lineWidth = brushSize;
      ctx.strokeStyle = color;
      ctx.fillStyle = fillShape ? secondaryColor : 'transparent';

      if (tool === 'line') {
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(coords.x, coords.y);
        ctx.stroke();
      } else if (tool === 'rect') {
        const x = Math.min(start.x, coords.x);
        const y = Math.min(start.y, coords.y);
        const w = Math.abs(coords.x - start.x);
        const h = Math.abs(coords.y - start.y);
        if (fillShape) ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
      } else if (tool === 'circle') {
        const rx = Math.abs(coords.x - start.x) / 2;
        const ry = Math.abs(coords.y - start.y) / 2;
        const cx = Math.min(start.x, coords.x) + rx;
        const cy = Math.min(start.y, coords.y) + ry;
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
        if (fillShape) ctx.fill();
        ctx.stroke();
      }
    }
  };

  const handlePointerUp = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (e) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }

    if (tool === 'hand') {
      if (isMovingSelectionRef.current) {
        isMovingSelectionRef.current = false;
        moveStartPosRef.current = null;
        initialSelectionPosRef.current = null;
        updateActiveThumbnail();
        renderOnionSkin();
        return;
      }

      if (isDrawingRef.current && startPosRef.current) {
        isDrawingRef.current = false;
        const start = startPosRef.current;
        startPosRef.current = null;
        setMarqueeRect(null);

        const canvas = mainCanvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const coords = e ? getCanvasCoords(e) : start;
        const minX = Math.min(start.x, coords.x);
        const minY = Math.min(start.y, coords.y);
        const w = Math.abs(coords.x - start.x);
        const h = Math.abs(coords.y - start.y);

        if (handSelectMode === 'object') {
          // Whole Object mode: clicking OR selecting any small bit expands to the full connected object
          const region: RectBounds =
            w >= 4 || h >= 4
              ? { x: minX, y: minY, width: w, height: h }
              : { x: coords.x, y: coords.y, width: 1, height: 1 };
          const extracted = extractConnectedObject(
            ctx,
            region,
            CANVAS_WIDTH,
            CANVAS_HEIGHT,
            canvasBgColor
          );
          if (extracted) {
            saveUndoSnapshot();
            ctx.putImageData(extracted.baseSnapshot, 0, 0);
            ctx.drawImage(extracted.floatCanvas, extracted.bounds.x, extracted.bounds.y);
            setSelection({
              isActive: true,
              x: extracted.bounds.x,
              y: extracted.bounds.y,
              width: extracted.bounds.width,
              height: extracted.bounds.height,
              floatingCanvas: extracted.floatCanvas,
              baseSnapshot: extracted.baseSnapshot,
            });
            soundFx.playClick();
          }
        } else if (w >= 4 && h >= 4) {
          // Single Area mode: select only the dragged rectangular region
          saveUndoSnapshot();
          const floatCanvas = document.createElement('canvas');
          floatCanvas.width = w;
          floatCanvas.height = h;
          const fCtx = floatCanvas.getContext('2d');
          if (fCtx) {
            fCtx.drawImage(canvas, minX, minY, w, h, 0, 0, w, h);
            ctx.fillStyle = canvasBgColor;
            ctx.fillRect(minX, minY, w, h);
            const baseSnap = ctx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
            ctx.drawImage(floatCanvas, minX, minY);

            setSelection({
              isActive: true,
              x: minX,
              y: minY,
              width: w,
              height: h,
              floatingCanvas: floatCanvas,
              baseSnapshot: baseSnap,
            });
            soundFx.playClick();
          }
        }
        return;
      }
      return;
    }

    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    startPosRef.current = null;
    lastPointRef.current = null;
    snapshotRef.current = null;
    brushStateRef.current.distance = 0;
    updateActiveThumbnail();
    renderOnionSkin();
  };

  // Export handlers
  const handleExportGif = async () => {
    soundFx.playClick();
    if (frames.length === 0) return;
    setExportState({
      open: true,
      format: 'gif',
      progress: 0,
      currentFrame: 1,
      totalFrames: frames.length,
      completed: false,
    });

    try {
      const canvasList = frames.map((f) => f.canvas);
      const blob = await createGifBlob(canvasList, fps, (current, total) => {
        setExportState((prev) => ({
          ...prev,
          currentFrame: current,
          progress: Math.round((current / total) * 100),
        }));
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'flipbook_animation.gif';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      soundFx.playDing();
      setExportState((prev) => ({
        ...prev,
        completed: true,
        progress: 100,
      }));
    } catch {
      setNoticeMessage('Error exporting GIF. Please try again.');
      setExportState((prev) => ({ ...prev, open: false }));
    }
  };

  const handleExportWebm = async () => {
    soundFx.playClick();
    if (frames.length === 0) return;
    setExportState({
      open: true,
      format: 'webm',
      progress: 0,
      currentFrame: 1,
      totalFrames: frames.length * 2,
      completed: false,
    });

    try {
      const canvasList = frames.map((f) => f.canvas);
      const blob = await createWebmBlob(canvasList, fps, (current, total) => {
        setExportState((prev) => ({
          ...prev,
          currentFrame: current,
          progress: Math.round((current / total) * 100),
        }));
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'flipbook_animation.webm';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      soundFx.playDing();
      setExportState((prev) => ({
        ...prev,
        completed: true,
        progress: 100,
      }));
    } catch {
      setNoticeMessage('WebM recording is not supported by this browser.');
      setExportState((prev) => ({ ...prev, open: false }));
    }
  };

  const handleExportStandaloneHtml = () => {
    soundFx.playClick();
    const htmlCode = generateStandaloneHtml();
    const blob = new Blob([htmlCode], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'flipbook_studio_standalone.html';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    soundFx.playDing();
  };

  const handleSaveProjectJson = () => {
    soundFx.playClick();
    const projectData = {
      version: '1.0',
      fps,
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      frames: frames.map((f) => f.canvas.toDataURL('image/png')),
    };
    const jsonStr = JSON.stringify(projectData);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'my_flipbook_project.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    soundFx.playDing();
  };

  const handleLoadProjectJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const json = JSON.parse(event.target?.result as string);
        if (json.frames && Array.isArray(json.frames)) {
          const loadedFrames: FrameItem[] = [];
          for (let i = 0; i < json.frames.length; i++) {
            const img = new Image();
            img.src = json.frames[i];
            await new Promise((res) => { img.onload = res; });
            const c = createEmptyCanvas();
            const ctx = c.getContext('2d');
            if (ctx) ctx.drawImage(img, 0, 0);
            loadedFrames.push({
              id: `frame_${Date.now()}_${i}`,
              canvas: c,
              thumbnail: json.frames[i],
              undoStack: [],
              redoStack: [],
            });
          }
          if (loadedFrames.length > 0) {
            setFrames(loadedFrames);
            setActiveFrameIndex(0);
            if (json.fps) setFps(json.fps);
            syncActiveFrameToCanvas(0, loadedFrames);
            soundFx.playAddFrame();
          }
        }
      } catch {
        setNoticeMessage('Invalid project file. Please choose a valid Flipbook .json export.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Window Dragging
  const handleTitlePointerDown = (e: React.PointerEvent) => {
    if (isMaximized) return;
    setIsDraggingWindow(true);
    setDragOffset({
      x: e.clientX - windowPos.x,
      y: e.clientY - windowPos.y,
    });
    setIsWindowActive(true);
  };

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (!isDraggingWindow) return;
      setWindowPos({
        x: Math.max(0, Math.min(window.innerWidth - 300, e.clientX - dragOffset.x)),
        y: Math.max(0, Math.min(window.innerHeight - 150, e.clientY - dragOffset.y)),
      });
    };
    const handlePointerUp = () => {
      setIsDraggingWindow(false);
    };

    if (isDraggingWindow) {
      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerUp);
    }
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [isDraggingWindow, dragOffset]);

  // Click outside menu closer
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (!target.closest('.win-menubar') &&
          !target.closest('.win-menu-dropdown') &&
          !target.closest('#start-btn') &&
          !target.closest('#start-menu')) {
        setActiveMenu(null);
        setStartMenuOpen(false);
      }
    };
    window.addEventListener('click', handleClickOutside);
    return () => window.removeEventListener('click', handleClickOutside);
  }, []);

  return (
    <div className="relative w-screen h-screen overflow-hidden retro-desktop-bg text-xs select-none">
      {showCrtScanlines && (
        <div className="retro-crt-overlay fixed inset-0 pointer-events-none z-[100]" />
      )}
      <input
        type="file"
        id="projectFileInput"
        accept=".json"
        className="hidden"
        onChange={handleLoadProjectJson}
      />

      {/* Main App Window */}
      <div
        className={`win-window absolute flex flex-col z-10 ${
          isMaximized
            ? 'top-0 left-0 right-0 bottom-7'
            : 'rounded-none shadow-2xl'
        }`}
          style={
            isMaximized
              ? undefined
              : {
                  left: `${windowPos.x}px`,
                  top: `${windowPos.y}px`,
                  width: 'calc(100vw - 32px)',
                  maxWidth: '1120px',
                  height: 'calc(100vh - 50px)',
                  maxHeight: '780px',
                }
          }
          onPointerDown={() => setIsWindowActive(true)}
        >
          {/* Window Title Bar */}
          <div
            className={`win-titlebar flex items-center justify-between px-2 py-1 select-none ${
              !isMaximized ? 'cursor-move' : ''
            } ${!isWindowActive ? 'inactive' : ''}`}
            onPointerDown={handleTitlePointerDown}
            onDoubleClick={() => setIsMaximized((m) => !m)}
          >
            <div className="flex items-center gap-1.5 font-retro-pixel font-bold tracking-wide text-sm">
              <span className="text-sm">🎬</span>
              <span>Flipbook Studio '95</span>
              <span className="font-mono text-[11px] font-normal opacity-90">
                · {frames.length} {frames.length === 1 ? 'frame' : 'frames'} · {fps} FPS
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0" onPointerDown={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="win-button w-4.5 h-4 flex items-center justify-center text-[10px] leading-none font-bold"
                onClick={() => {
                  soundFx.playClick();
                  setIsMaximized((m) => !m);
                }}
                title={isMaximized ? 'Restore' : 'Maximize'}
              >
                {isMaximized ? '❐' : '□'}
              </button>
              <button
                type="button"
                className="win-button w-4.5 h-4 flex items-center justify-center text-[10px] leading-none font-bold"
                onClick={() => {
                  soundFx.playClick();
                  setNewCanvasDialogOpen(true);
                }}
                title="New Canvas"
              >
                ✕
              </button>
            </div>
          </div>

          {/* Classic Menu Bar */}
          <div className="win-menubar relative flex items-center gap-1 px-1.5 py-0.5 bg-[#c0c0c0] border-b border-[#808080] text-xs">
            {/* File Menu */}
            <div className="relative">
              <button
                type="button"
                className={`px-2 py-0.5 win-button text-xs whitespace-nowrap shrink-0 ${activeMenu === 'file' ? 'active' : ''}`}
                onClick={() => {
                  soundFx.playClick();
                  setActiveMenu(activeMenu === 'file' ? null : 'file');
                }}
              >
                <span className="underline">F</span>ile
              </button>
              {activeMenu === 'file' && (
                <div className="win-menu-dropdown absolute top-full left-0 w-56 bg-[#c0c0c0] win-outset shadow-lg py-1 z-50">
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer flex justify-between font-bold"
                    onClick={() => {
                      soundFx.playClick();
                      setActiveMenu(null);
                      setNewCanvasDialogOpen(true);
                    }}
                  >
                    <span>New Blank Canvas...</span>
                    <span className="opacity-70 font-normal">Ctrl+N</span>
                  </div>
                  <div className="border-t border-[#808080] my-1"></div>
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer font-bold flex justify-between"
                    onClick={() => {
                      setActiveMenu(null);
                      handleExportGif();
                    }}
                  >
                    <span>Export Animated GIF...</span>
                    <span>🎞</span>
                  </div>
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer flex justify-between"
                    onClick={() => {
                      setActiveMenu(null);
                      handleExportWebm();
                    }}
                  >
                    <span>Export WebM Video...</span>
                    <span>📹</span>
                  </div>
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer"
                    onClick={() => {
                      setActiveMenu(null);
                      handleExportStandaloneHtml();
                    }}
                  >
                    Download Standalone HTML...
                  </div>
                  <div className="border-t border-[#808080] my-1"></div>
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer"
                    onClick={() => {
                      setActiveMenu(null);
                      handleSaveProjectJson();
                    }}
                  >
                    Save Project (.json)...
                  </div>
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer"
                    onClick={() => {
                      setActiveMenu(null);
                      document.getElementById('projectFileInput')?.click();
                    }}
                  >
                    Load Project (.json)...
                  </div>
                </div>
              )}
            </div>

            {/* Edit Menu */}
            <div className="relative">
              <button
                type="button"
                className={`px-2 py-0.5 win-button text-xs whitespace-nowrap shrink-0 ${activeMenu === 'edit' ? 'active' : ''}`}
                onClick={() => {
                  soundFx.playClick();
                  setActiveMenu(activeMenu === 'edit' ? null : 'edit');
                }}
              >
                <span className="underline">E</span>dit
              </button>
              {activeMenu === 'edit' && (
                <div className="win-menu-dropdown absolute top-full left-0 w-48 bg-[#c0c0c0] win-outset shadow-lg py-1 z-50">
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer flex justify-between"
                    onClick={() => {
                      setActiveMenu(null);
                      handleUndo();
                    }}
                  >
                    <span>Undo</span>
                    <span className="opacity-70">Ctrl+Z</span>
                  </div>
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer flex justify-between"
                    onClick={() => {
                      setActiveMenu(null);
                      handleRedo();
                    }}
                  >
                    <span>Redo</span>
                    <span className="opacity-70">Ctrl+Y</span>
                  </div>
                  <div className="border-t border-[#808080] my-1"></div>
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer"
                    onClick={() => {
                      setActiveMenu(null);
                      handleClearFrame();
                    }}
                  >
                    Clear Current Frame
                  </div>
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer"
                    onClick={() => {
                      setActiveMenu(null);
                      handleDuplicateFrame();
                    }}
                  >
                    Duplicate Frame (D)
                  </div>
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer"
                    onClick={() => {
                      setActiveMenu(null);
                      handleDeleteFrame();
                    }}
                  >
                    Delete Frame
                  </div>
                </div>
              )}
            </div>

            {/* View Menu */}
            <div className="relative">
              <button
                type="button"
                className={`px-2 py-0.5 win-button text-xs whitespace-nowrap shrink-0 ${activeMenu === 'view' ? 'active' : ''}`}
                onClick={() => {
                  soundFx.playClick();
                  setActiveMenu(activeMenu === 'view' ? null : 'view');
                }}
              >
                <span className="underline">V</span>iew
              </button>
              {activeMenu === 'view' && (
                <div className="win-menu-dropdown absolute top-full left-0 w-52 bg-[#c0c0c0] win-outset shadow-lg py-1 z-50">
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer flex items-center justify-between"
                    onClick={() => {
                      soundFx.playClick();
                      setOnionSkinEnabled((o) => !o);
                    }}
                  >
                    <span>Onion Skin (Ghosts)</span>
                    <span>{onionSkinEnabled ? '✓' : ''}</span>
                  </div>
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer flex items-center justify-between"
                    onClick={() => {
                      soundFx.playClick();
                      setShowNextGhost((g) => !g);
                    }}
                  >
                    <span>Show Next Frame Ghost</span>
                    <span>{showNextGhost ? '✓' : ''}</span>
                  </div>
                  <div className="border-t border-[#808080] my-1"></div>
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer flex items-center justify-between"
                    onClick={() => {
                      soundFx.playClick();
                      setShowGrid((g) => !g);
                    }}
                  >
                    <span>Alignment Grid</span>
                    <span>{showGrid ? '✓' : ''}</span>
                  </div>
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer flex items-center justify-between"
                    onClick={() => {
                      soundFx.playClick();
                      setShowCrtScanlines((s) => !s);
                    }}
                  >
                    <span>Retro CRT Scanlines</span>
                    <span>{showCrtScanlines ? '✓' : ''}</span>
                  </div>
                  <div className="border-t border-[#808080] my-1"></div>
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer flex items-center justify-between"
                    onClick={() => {
                      soundFx.playClick();
                      setZoomLevel(1);
                    }}
                  >
                    <span>Zoom: 100% Normal</span>
                    <span>{zoomLevel === 1 ? '✓' : ''}</span>
                  </div>
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer flex items-center justify-between"
                    onClick={() => {
                      soundFx.playClick();
                      setZoomLevel(1.5);
                    }}
                  >
                    <span>Zoom: 150% Large</span>
                    <span>{zoomLevel === 1.5 ? '✓' : ''}</span>
                  </div>
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer flex items-center justify-between"
                    onClick={() => {
                      soundFx.playClick();
                      setZoomLevel(0.75);
                    }}
                  >
                    <span>Zoom: 75% Small</span>
                    <span>{zoomLevel === 0.75 ? '✓' : ''}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Help Menu */}
            <div className="relative">
              <button
                type="button"
                className={`px-2 py-0.5 win-button text-xs whitespace-nowrap shrink-0 ${activeMenu === 'help' ? 'active' : ''}`}
                onClick={() => {
                  soundFx.playClick();
                  setActiveMenu(activeMenu === 'help' ? null : 'help');
                }}
              >
                <span className="underline">H</span>elp
              </button>
              {activeMenu === 'help' && (
                <div className="win-menu-dropdown absolute top-full left-0 w-48 bg-[#c0c0c0] win-outset shadow-lg py-1 z-50">
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer"
                    onClick={() => {
                      setActiveMenu(null);
                      setHelpDialogOpen(true);
                    }}
                  >
                    Animation Tips
                  </div>
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer"
                    onClick={() => {
                      setActiveMenu(null);
                      setShortcutsDialogOpen(true);
                    }}
                  >
                    Keyboard Shortcuts
                  </div>
                  <div className="border-t border-[#808080] my-1"></div>
                  <div
                    className="px-3 py-1 hover:bg-[#000080] hover:text-white cursor-pointer font-bold"
                    onClick={() => {
                      setActiveMenu(null);
                      setAboutDialogOpen(true);
                    }}
                  >
                    About Flipbook Studio...
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Streamlined Single-Row Control Bar */}
          <div className="flex flex-wrap items-center justify-between px-2 py-1 bg-[#c0c0c0] border-b border-[#808080] gap-2">
            {/* Project & Undo/Redo */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="win-button px-2 py-1 font-bold text-xs flex items-center gap-1 whitespace-nowrap shrink-0"
                onClick={() => {
                  soundFx.playClick();
                  setNewCanvasDialogOpen(true);
                }}
                title="Start a new blank canvas (Ctrl+N)"
              >
                <span>📄</span>
                <span>New</span>
              </button>
              <button
                type="button"
                className="win-button px-2 py-1 text-xs whitespace-nowrap shrink-0"
                onClick={handleUndo}
                title="Undo (Ctrl+Z)"
              >
                ↶ Undo
              </button>
              <button
                type="button"
                className="win-button px-2 py-1 text-xs whitespace-nowrap shrink-0"
                onClick={handleRedo}
                title="Redo (Ctrl+Y)"
              >
                ↷ Redo
              </button>
            </div>

            <div className="w-[2px] h-5 bg-[#808080] border-r border-white hidden sm:block" />

            {/* Playback & Speed */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="win-button px-2 py-1 font-bold text-xs whitespace-nowrap shrink-0"
                onClick={() => {
                  soundFx.playClick();
                  setActiveFrameIndex((i) => Math.max(0, i - 1));
                }}
                title="Previous Frame ([)"
              >
                ◀
              </button>
              <button
                type="button"
                className={`win-button px-3 py-1 font-bold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 ${isPlaying ? 'active' : ''}`}
                onClick={() => {
                  soundFx.playClick();
                  setIsPlaying((p) => !p);
                }}
                title="Play / Pause (Space)"
              >
                <span>{isPlaying ? '❚❚' : '▶'}</span>
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                className="win-button px-2 py-1 font-bold text-xs whitespace-nowrap shrink-0"
                onClick={() => {
                  soundFx.playClick();
                  setActiveFrameIndex((i) => Math.min(frames.length - 1, i + 1));
                }}
                title="Next Frame (])"
              >
                ▶
              </button>
              <button
                type="button"
                className={`win-button px-2 py-1 text-xs whitespace-nowrap shrink-0 ${isLooping ? 'active font-bold' : ''}`}
                onClick={() => {
                  soundFx.playClick();
                  setIsLooping((l) => !l);
                }}
                title="Loop animation"
              >
                🔁
              </button>

              <span className="win-inset px-2 py-0.5 bg-white font-mono text-xs font-bold min-w-16 text-center whitespace-nowrap">
                {activeFrameIndex + 1} / {frames.length}
              </span>

              <div className="flex items-center gap-1.5 pl-1">
                <input
                  type="range"
                  min="1"
                  max="24"
                  value={fps}
                  onChange={(e) => setFps(parseInt(e.target.value, 10))}
                  className="w-18 cursor-pointer accent-[#000080]"
                  title="Playback speed (1–24 FPS)"
                />
                <span className="font-mono text-xs font-bold w-12 text-right whitespace-nowrap">{fps} FPS</span>
              </div>
            </div>

            <div className="w-[2px] h-5 bg-[#808080] border-r border-white hidden md:block" />

            {/* Onion Skin & Export */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className={`win-button px-2 py-1 text-xs whitespace-nowrap shrink-0 ${onionSkinEnabled ? 'active font-bold text-[#000080]' : ''}`}
                onClick={() => {
                  soundFx.playClick();
                  setOnionSkinEnabled((o) => !o);
                }}
                title="Onion Skin (O) — Red ghost shows previous frame"
              >
                👻 Onion
              </button>
              {onionSkinEnabled && (
                <>
                  <button
                    type="button"
                    className={`win-button px-1.5 py-1 text-[11px] whitespace-nowrap shrink-0 ${showNextGhost ? 'active font-bold text-[#0055aa]' : ''}`}
                    onClick={() => {
                      soundFx.playClick();
                      setShowNextGhost((g) => !g);
                    }}
                    title="Also show next frame in blue"
                  >
                    +Next
                  </button>
                  <input
                    type="range"
                    min="0.1"
                    max="0.8"
                    step="0.05"
                    value={onionOpacity}
                    onChange={(e) => setOnionOpacity(parseFloat(e.target.value))}
                    className="w-14 cursor-pointer accent-[#000080]"
                    title="Onion skin opacity"
                  />
                </>
              )}

              <button
                type="button"
                className="win-button px-2.5 py-1 font-bold text-xs bg-[#ffffc0] whitespace-nowrap shrink-0 ml-1"
                onClick={handleExportGif}
                title="Export as Animated GIF"
              >
                💾 Export GIF
              </button>
            </div>
          </div>

          {/* Main Workspace */}
          <div className="flex-1 flex overflow-hidden p-1.5 gap-1.5 bg-[#c0c0c0]">
            {/* Left Classic MS Paint Toolbox */}
            <div className="w-26 flex flex-col gap-1.5 shrink-0 select-none overflow-y-auto">
              <div className="grid grid-cols-2 gap-1 win-inset p-1 bg-[#c0c0c0]">
                <button
                  type="button"
                  className={`win-button h-7 flex items-center justify-center text-sm ${tool === 'brush' ? 'active' : ''}`}
                  onClick={() => changeTool('brush')}
                  title="Brush (B)"
                >
                  ✏️
                </button>
                <button
                  type="button"
                  className={`win-button h-7 flex items-center justify-center text-sm ${tool === 'eraser' ? 'active' : ''}`}
                  onClick={() => changeTool('eraser')}
                  title="Rubber / Eraser (E)"
                >
                  <RubberIcon />
                </button>
                <button
                  type="button"
                  className={`win-button h-7 flex items-center justify-center text-sm ${tool === 'hand' ? 'active font-bold' : ''}`}
                  onClick={() => changeTool('hand')}
                  title="Hand: Select & Move Objects (H / M)"
                >
                  ✋
                </button>
                <button
                  type="button"
                  className={`win-button h-7 flex items-center justify-center text-sm ${tool === 'bucket' ? 'active' : ''}`}
                  onClick={() => changeTool('bucket')}
                  title="Fill Bucket"
                >
                  🪣
                </button>
                <button
                  type="button"
                  className={`win-button h-7 flex items-center justify-center text-sm ${tool === 'picker' ? 'active' : ''}`}
                  onClick={() => changeTool('picker')}
                  title="Eyedropper"
                >
                  💉
                </button>
                <button
                  type="button"
                  className={`win-button h-7 flex items-center justify-center text-sm ${tool === 'line' ? 'active' : ''}`}
                  onClick={() => changeTool('line')}
                  title="Line"
                >
                  📏
                </button>
                <button
                  type="button"
                  className={`win-button h-7 flex items-center justify-center text-sm ${tool === 'rect' ? 'active' : ''}`}
                  onClick={() => changeTool('rect')}
                  title="Rectangle"
                >
                  ▭
                </button>
                <button
                  type="button"
                  className={`win-button h-7 flex items-center justify-center text-sm ${tool === 'circle' ? 'active' : ''}`}
                  onClick={() => changeTool('circle')}
                  title="Circle"
                >
                  ⬭
                </button>
                <button
                  type="button"
                  className="col-span-2 win-button h-6 flex items-center justify-center gap-1 text-[11px]"
                  onClick={handleClearFrame}
                  title="Clear current frame"
                >
                  <span>🗑</span>
                  <span>Clear</span>
                </button>
              </div>

              {/* Active Tool Label */}
              <div className="text-center text-[11px] font-bold text-[#000080] py-0.5 bg-[#dfdfdf] win-outset-thin">
                {tool === 'brush'
                  ? 'Brush'
                  : tool === 'eraser'
                  ? 'Rubber'
                  : tool === 'hand'
                  ? 'Hand / Move'
                  : tool === 'bucket'
                  ? 'Fill Bucket'
                  : tool === 'picker'
                  ? 'Eyedropper'
                  : tool === 'line'
                  ? 'Line'
                  : tool === 'rect'
                  ? 'Rectangle'
                  : 'Circle'}
              </div>

              {/* Hand Tool Options */}
              {tool === 'hand' && (
                <div className="win-inset p-1.5 bg-[#d4d0c8] flex flex-col gap-1.5 text-center">
                  <div className="flex gap-1">
                    <button
                      type="button"
                      className={`win-button flex-1 py-1 text-[10px] leading-tight ${handSelectMode === 'object' ? 'active font-bold text-[#000080]' : ''}`}
                      onClick={() => {
                        soundFx.playClick();
                        setHandSelectMode('object');
                      }}
                      title="Select whole connected object by clicking or dragging over any bit"
                    >
                      Whole Obj
                    </button>
                    <button
                      type="button"
                      className={`win-button flex-1 py-1 text-[10px] leading-tight ${handSelectMode === 'area' ? 'active font-bold text-[#000080]' : ''}`}
                      onClick={() => {
                        soundFx.playClick();
                        setHandSelectMode('area');
                      }}
                      title="Drag a box to select a single rectangular area"
                    >
                      Single Area
                    </button>
                  </div>
                  <div className="text-[10px] text-gray-700 leading-tight">
                    {handSelectMode === 'object'
                      ? 'Click or drag any bit to select the whole object.'
                      : 'Drag a box to select a single area.'}
                  </div>
                  {selection.isActive ? (
                    <div className="flex flex-col gap-1 pt-1 border-t border-gray-400">
                      <button
                        type="button"
                        className="win-button w-full py-0.5 text-[10px] font-bold bg-[#ffffc0]"
                        onClick={commitSelection}
                        title="Drop object in place (Enter)"
                      >
                        ✓ Drop
                      </button>
                      <button
                        type="button"
                        className="win-button w-full py-0.5 text-[10px] text-red-700"
                        onClick={handleDeleteSelection}
                        title="Delete selection (Del)"
                      >
                        🗑 Delete
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="win-button w-full py-0.5 text-[10px] mt-0.5"
                      onClick={handleSelectAll}
                      title="Select all artwork (Ctrl+A)"
                    >
                      Select All
                    </button>
                  )}
                </div>
              )}

              {/* Brush Style Selector (when Brush is active) */}
              {tool === 'brush' && (
                <div className="win-inset p-1 bg-[#d4d0c8] flex flex-col gap-1">
                  <div className="text-[10px] font-bold text-center text-gray-800 capitalize">
                    {brushStyle}
                  </div>
                  <div className="grid grid-cols-2 gap-0.5">
                    {(
                      [
                        { id: 'round', icon: '✏️', tip: 'Round pen' },
                        { id: 'chisel', icon: '✒️', tip: 'Chisel calligraphy' },
                        { id: 'spray', icon: '💨', tip: 'Spray airbrush' },
                        { id: 'dither', icon: '🏁', tip: '50% Dither pattern' },
                        { id: 'marker', icon: '🖍️', tip: 'Marker highlighter' },
                        { id: 'neon', icon: '💡', tip: 'Neon glow' },
                        { id: 'rainbow', icon: '🌈', tip: 'Animated: Rainbow' },
                        { id: 'stars', icon: '✨', tip: 'Animated: Stars' },
                        { id: 'fire', icon: '🔥', tip: 'Animated: Fire' },
                        { id: 'hearts', icon: '💖', tip: 'Animated: Hearts' },
                      ] as const
                    ).map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        className={`win-button h-6 text-xs flex items-center justify-center ${brushStyle === b.id ? 'active' : ''}`}
                        onClick={() => {
                          soundFx.playClick();
                          setBrushStyle(b.id);
                        }}
                        title={b.tip}
                      >
                        {b.icon}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Size & Shape Fill Options */}
              {(tool === 'brush' || tool === 'eraser' || tool === 'line' || tool === 'rect' || tool === 'circle') && (
                <div className="win-inset p-1 flex flex-col items-center gap-1 bg-[#d4d0c8]">
                  <span className="text-[10px] font-bold text-gray-700">Size · {brushSize}px</span>
                  <div className="grid grid-cols-3 gap-1 w-full">
                    {[1, 2, 4, 8, 16, 24].map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        className={`h-5 win-button flex items-center justify-center cursor-pointer ${
                          brushSize === sz ? 'active' : ''
                        }`}
                        onClick={() => {
                          soundFx.playClick();
                          setBrushSize(sz);
                        }}
                        title={`Size ${sz}px`}
                      >
                        <div
                          className="rounded-full bg-black"
                          style={{
                            width: `${Math.min(sz, 10)}px`,
                            height: `${Math.min(sz, 10)}px`,
                          }}
                        />
                      </button>
                    ))}
                  </div>

                  {(tool === 'rect' || tool === 'circle') && (
                    <div className="w-full pt-1 border-t border-gray-400 flex gap-1">
                      <button
                        type="button"
                        className={`win-button flex-1 py-0.5 text-[10px] ${!fillShape ? 'active font-bold' : ''}`}
                        onClick={() => setFillShape(false)}
                      >
                        Outline
                      </button>
                      <button
                        type="button"
                        className={`win-button flex-1 py-0.5 text-[10px] ${fillShape ? 'active font-bold' : ''}`}
                        onClick={() => setFillShape(true)}
                      >
                        Solid
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Center Canvas + Color Strip + Filmstrip */}
            <div className="flex-1 flex flex-col min-w-0 overflow-hidden gap-1">
              <div
                className="flex-1 win-inset-deep bg-[#808080] overflow-auto flex items-center justify-center p-2 relative"
                style={{ imageRendering: 'pixelated' }}
              >
                <div
                  className="relative shadow-xl border border-black shrink-0"
                  style={{
                    width: `${CANVAS_WIDTH * zoomLevel}px`,
                    height: `${CANVAS_HEIGHT * zoomLevel}px`,
                    backgroundColor: canvasBgColor,
                  }}
                >
                  <canvas
                    ref={mainCanvasRef}
                    width={CANVAS_WIDTH}
                    height={CANVAS_HEIGHT}
                    className={`absolute top-0 left-0 w-full h-full z-10 ${
                      tool === 'hand'
                        ? isMovingSelectionRef.current
                          ? 'cursor-grabbing'
                          : selection.isActive &&
                            mouseCoords !== null &&
                            mouseCoords.x >= selection.x &&
                            mouseCoords.x <= selection.x + selection.width &&
                            mouseCoords.y >= selection.y &&
                            mouseCoords.y <= selection.y + selection.height
                          ? 'cursor-grab'
                          : 'cursor-crosshair'
                        : 'cursor-crosshair'
                    }`}
                    style={{ imageRendering: 'pixelated', touchAction: 'none' }}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    onPointerLeave={() => {
                      if (!isDrawingRef.current) {
                        setMouseCoords(null);
                      }
                      setPickerHover(null);
                    }}
                    onContextMenu={(e) => e.preventDefault()}
                  />

                  {/* Marquee creation box */}
                  {marqueeRect && marqueeRect.width > 0 && marqueeRect.height > 0 && (
                    <div
                      className="absolute pointer-events-none z-25 border border-dashed border-black"
                      style={{
                        left: `${marqueeRect.x * zoomLevel}px`,
                        top: `${marqueeRect.y * zoomLevel}px`,
                        width: `${marqueeRect.width * zoomLevel}px`,
                        height: `${marqueeRect.height * zoomLevel}px`,
                        outline: '1px dashed white',
                        backgroundColor: 'rgba(0, 0, 128, 0.08)',
                      }}
                    />
                  )}

                  {/* Active Hand Selection Overlay */}
                  {selection.isActive && (
                    <div
                      className="absolute z-25 border border-dashed border-black select-none pointer-events-none"
                      style={{
                        left: `${selection.x * zoomLevel}px`,
                        top: `${selection.y * zoomLevel}px`,
                        width: `${selection.width * zoomLevel}px`,
                        height: `${selection.height * zoomLevel}px`,
                        outline: '1px dashed white',
                        backgroundColor: 'rgba(0, 0, 128, 0.05)',
                      }}
                    >
                      <div className="absolute -top-1 -left-1 w-2 h-2 bg-white border border-black" />
                      <div className="absolute -top-1 -right-1 w-2 h-2 bg-white border border-black" />
                      <div className="absolute -bottom-1 -left-1 w-2 h-2 bg-white border border-black" />
                      <div className="absolute -bottom-1 -right-1 w-2 h-2 bg-white border border-black" />
                      <div className="absolute -top-5 left-0 px-1 py-0.5 bg-[#ffffc0] border border-black text-[9px] font-sans font-bold text-black whitespace-nowrap shadow">
                        Drag to move · Enter to drop · Del to delete
                      </div>
                    </div>
                  )}

                  {/* Onion Skin overlay canvas */}
                  <canvas
                    ref={onionCanvasRef}
                    width={CANVAS_WIDTH}
                    height={CANVAS_HEIGHT}
                    className="absolute top-0 left-0 w-full h-full pointer-events-none z-20"
                    style={{ imageRendering: 'pixelated' }}
                  />

                  {showGrid && (
                    <div
                      className="absolute top-0 left-0 w-full h-full pointer-events-none z-30"
                      style={{
                        backgroundImage:
                          'linear-gradient(to right, rgba(0,0,0,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(0,0,0,0.12) 1px, transparent 1px)',
                        backgroundSize: `${32 * zoomLevel}px ${32 * zoomLevel}px`,
                      }}
                    />
                  )}

                  {/* Eyedropper Zoom Magnifier Loupe */}
                  {tool === 'picker' && pickerHover && (
                    <div
                      className="absolute pointer-events-none z-40 win-window bg-[#c0c0c0] p-1 shadow-xl flex flex-col gap-1"
                      style={{
                        left: `${
                          pickerHover.x * zoomLevel > CANVAS_WIDTH * zoomLevel - 135
                            ? Math.max(4, pickerHover.x * zoomLevel - 122)
                            : pickerHover.x * zoomLevel + 16
                        }px`,
                        top: `${
                          pickerHover.y * zoomLevel > CANVAS_HEIGHT * zoomLevel - 145
                            ? Math.max(4, pickerHover.y * zoomLevel - 138)
                            : pickerHover.y * zoomLevel + 16
                        }px`,
                      }}
                    >
                      <canvas
                        ref={loupeCanvasRef}
                        width={99}
                        height={99}
                        className="win-inset block bg-white"
                        style={{ imageRendering: 'pixelated' }}
                      />
                      <div className="flex items-center justify-between gap-1.5 px-0.5 text-[10px] font-mono">
                        <span
                          className="w-3.5 h-3.5 win-outset-thin shrink-0"
                          style={{ backgroundColor: pickerHover.hex }}
                        />
                        <span className="font-bold uppercase text-black">{pickerHover.hex}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Clean Color Palette Strip (Colors Only) */}
              <div className="flex items-center gap-2 px-1.5 py-1 bg-[#c0c0c0] border-t border-[#808080] shrink-0">
                <button
                  type="button"
                  className="relative w-8 h-8 win-inset bg-[#c0c0c0] shrink-0 cursor-pointer"
                  onClick={() => {
                    soundFx.playClick();
                    const prevPrimary = primaryColor;
                    setPrimaryColor(secondaryColor);
                    setSecondaryColor(prevPrimary);
                  }}
                  title="Click to swap Primary & Secondary colors"
                >
                  <div
                    className="absolute bottom-1 right-1 w-4 h-4 win-outset-thin"
                    style={{ backgroundColor: secondaryColor }}
                  />
                  <div
                    className="absolute top-1 left-1 w-4 h-4 win-outset-thin z-10"
                    style={{ backgroundColor: primaryColor }}
                  />
                </button>

                <div className="grid grid-rows-2 grid-flow-col gap-0.5 win-inset p-0.5 bg-[#808080]">
                  {WIN95_PALETTE.map((hex, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className="w-4 h-4 win-outset-thin cursor-pointer focus:outline-none"
                      style={{ backgroundColor: hex }}
                      onClick={() => {
                        soundFx.playClick();
                        setPrimaryColor(hex);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        soundFx.playClick();
                        setSecondaryColor(hex);
                      }}
                      title={`${hex} (Left-click: Primary, Right-click: Secondary)`}
                    />
                  ))}
                </div>

                <label className="win-button px-2 py-1 text-[11px] cursor-pointer flex items-center gap-1 relative whitespace-nowrap shrink-0">
                  <span>🎨 Custom</span>
                  <input
                    type="color"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="w-4 h-4 p-0 border-0 cursor-pointer opacity-0 absolute inset-0"
                  />
                </label>

                <span className="ml-auto text-[10px] text-gray-700 hidden md:inline">
                  Left-click: Foreground · Right-click: Background
                </span>
              </div>

              {/* Filmstrip Timeline + Dedicated Frame Controls */}
              <div className="h-26 bg-[#c0c0c0] border-t border-[#808080] p-1 flex items-stretch gap-1.5 shrink-0">
                <div className="flex flex-col justify-center gap-1 shrink-0 w-24">
                  <div className="flex gap-1">
                    <button
                      type="button"
                      className="win-button flex-1 py-1 font-bold text-[11px]"
                      onClick={handleAddFrame}
                      title="Add blank frame (N)"
                    >
                      + Add
                    </button>
                    <button
                      type="button"
                      className="win-button flex-1 py-1 font-bold text-[11px]"
                      onClick={handleDuplicateFrame}
                      title="Duplicate active frame (D)"
                    >
                      📋 Dup
                    </button>
                  </div>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      className="win-button flex-1 py-0.5 text-[11px]"
                      onClick={() => handleMoveFrame('left')}
                      title="Move frame left"
                      disabled={activeFrameIndex === 0}
                    >
                      ◀
                    </button>
                    <button
                      type="button"
                      className="win-button flex-1 py-0.5 text-[11px]"
                      onClick={() => handleMoveFrame('right')}
                      title="Move frame right"
                      disabled={activeFrameIndex === frames.length - 1}
                    >
                      ▶
                    </button>
                    <button
                      type="button"
                      className="win-button flex-1 py-0.5 text-[11px] text-red-700"
                      onClick={handleDeleteFrame}
                      title="Delete frame"
                    >
                      🗑
                    </button>
                  </div>
                </div>

                <div className="flex-1 win-inset filmstrip-track px-2 flex items-center gap-2 overflow-x-auto">
                  {frames.map((frame, index) => {
                    const isActive = index === activeFrameIndex;
                    return (
                      <div
                        key={frame.id}
                        className={`relative shrink-0 flex flex-col items-center cursor-pointer p-1 ${
                          isActive
                            ? 'bg-[#000080] text-white ring-2 ring-[#ffff00]'
                            : 'bg-[#383838] text-gray-200 hover:bg-[#4a4a4a] border border-black'
                        }`}
                        onClick={() => {
                          if (isPlaying) setIsPlaying(false);
                          soundFx.playClick();
                          setActiveFrameIndex(index);
                        }}
                      >
                        <div className="w-14 h-10 bg-white border border-black overflow-hidden flex items-center justify-center">
                          {frame.thumbnail ? (
                            <img
                              src={frame.thumbnail}
                              alt={`Frame ${index + 1}`}
                              className="w-full h-full object-contain pointer-events-none"
                              style={{ imageRendering: 'pixelated' }}
                            />
                          ) : (
                            <div className="text-[10px] text-gray-400">Empty</div>
                          )}
                        </div>
                        <span className="text-[10px] font-mono font-bold mt-0.5">
                          #{index + 1}
                        </span>
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    className="shrink-0 w-14 h-14 win-button flex flex-col items-center justify-center gap-0.5 font-bold"
                    onClick={handleAddFrame}
                    title="Add new frame"
                  >
                    <span className="text-lg leading-none">+</span>
                    <span className="text-[9px]">New</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Simplified Bottom Status Bar */}
          <div className="h-5.5 bg-[#c0c0c0] border-t border-[#808080] px-1 py-0.5 flex items-center gap-1 text-[11px] shrink-0">
            <div className="win-inset px-2 py-0.5 flex-1 truncate bg-[#d4d0c8]">
              {isPlaying
                ? `Playing at ${fps} FPS (Space to pause)`
                : tool === 'hand'
                ? selection.isActive
                  ? 'Drag selection to move · Enter to drop · Delete to remove'
                  : handSelectMode === 'object'
                  ? 'Whole Object mode: click or drag any bit to select the whole drawing'
                  : 'Single Area mode: drag a box to select and move that area'
                : tool === 'brush'
                ? `Brush (${brushStyle}) · ${brushSize}px`
                : tool === 'eraser'
                ? `Rubber eraser · ${brushSize * 2}px`
                : tool === 'bucket'
                ? 'Click an enclosed area to fill with color'
                : tool === 'picker'
                ? pickerHover
                  ? `Eyedropper · ${pickerHover.hex.toUpperCase()} at (${pickerHover.x}, ${pickerHover.y})`
                  : 'Hover canvas to zoom in and pick an exact pixel color'
                : `Drag on canvas to draw a ${tool}`}
            </div>

            <div className="win-inset px-2 py-0.5 w-36 text-center font-mono bg-[#d4d0c8] whitespace-nowrap">
              {mouseCoords ? `${mouseCoords.x}, ${mouseCoords.y}` : '--- , ---'} · 640×480
            </div>
          </div>
        </div>

      {/* Retro Win95 Notice Dialog (replaces browser alert) */}
      {noticeMessage && (
        <div className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4">
          <div className="win-window w-80 bg-[#c0c0c0] shadow-2xl">
            <div className="win-titlebar flex items-center justify-between px-2 py-1">
              <span className="font-bold text-xs">Flipbook Studio</span>
              <button
                type="button"
                className="win-button w-4 h-3.5 text-[10px] leading-none"
                onClick={() => setNoticeMessage(null)}
              >
                ✕
              </button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="flex items-center gap-3 text-xs">
                <span className="text-2xl">⚠️</span>
                <span>{noticeMessage}</span>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  className="win-button px-5 py-1 font-bold"
                  onClick={() => {
                    soundFx.playClick();
                    setNoticeMessage(null);
                  }}
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* New Blank Canvas Dialog */}
      {newCanvasDialogOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="win-window w-96 bg-[#c0c0c0] shadow-2xl">
            <div className="win-titlebar flex items-center justify-between px-2 py-1">
              <div className="flex items-center gap-1 font-bold text-xs">
                <span>📄</span>
                <span>New Blank Canvas</span>
              </div>
              <button
                type="button"
                className="win-button w-4 h-3.5 text-[10px] leading-none"
                onClick={() => setNewCanvasDialogOpen(false)}
              >
                ✕
              </button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <div className="text-3xl">📄</div>
                <div>
                  <h4 className="font-bold text-xs">Start a Fresh Animation</h4>
                  <p className="text-[11px] text-gray-700">
                    Customize your blank canvas settings below.
                  </p>
                </div>
              </div>

              {/* Background Color Picker */}
              <div className="win-inset p-2.5 bg-white space-y-2">
                <span className="font-bold text-[11px] text-gray-800 block">
                  1. Choose Canvas Background:
                </span>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { label: 'White', color: '#ffffff', desc: 'Classic paper' },
                    { label: 'Black', color: '#000000', desc: 'Dark/Night' },
                    { label: 'Parchment', color: '#ffffdc', desc: 'Retro paper' },
                    { label: 'Teal 95', color: '#008080', desc: 'Desktop teal' },
                  ].map((bg) => (
                    <button
                      key={bg.color}
                      type="button"
                      className={`p-1.5 flex flex-col items-center justify-center gap-1 border-2 cursor-pointer ${
                        newCanvasBg === bg.color
                          ? 'border-[#000080] bg-[#e8f4fc]'
                          : 'border-gray-300 hover:border-gray-400'
                      }`}
                      onClick={() => setNewCanvasBg(bg.color)}
                    >
                      <div
                        className="w-7 h-5 border border-black shadow-inner"
                        style={{ backgroundColor: bg.color }}
                      />
                      <span className="text-[10px] font-bold">{bg.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Initial Frames Count */}
              <div className="win-inset p-2.5 bg-white space-y-2">
                <span className="font-bold text-[11px] text-gray-800 block">
                  2. Number of Initial Blank Frames:
                </span>
                <div className="flex gap-2">
                  {[
                    { label: '1 Frame', count: 1 },
                    { label: '4 Frames', count: 4 },
                    { label: '8 Frames', count: 8 },
                    { label: '12 Frames', count: 12 },
                  ].map((item) => (
                    <button
                      key={item.count}
                      type="button"
                      className={`flex-1 py-1 text-xs font-bold win-button ${
                        newCanvasFramesCount === item.count ? 'active font-black text-[#000080]' : ''
                      }`}
                      onClick={() => setNewCanvasFramesCount(item.count)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="text-[10px] text-gray-600 italic">
                * Note: This will start a fresh 640x480 animation project.
              </div>

              <div className="flex justify-end gap-2 pt-1 border-t border-gray-400">
                <button
                  type="button"
                  className="win-button px-4 py-1.5 font-bold bg-[#e8f4fc] text-[#000080]"
                  onClick={() => handleCreateNewCanvas(newCanvasBg, newCanvasFramesCount)}
                >
                  Create Blank Canvas
                </button>
                <button
                  type="button"
                  className="win-button px-4 py-1.5"
                  onClick={() => {
                    soundFx.playClick();
                    setNewCanvasDialogOpen(false);
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Export Progress Dialog */}
      {exportState.open && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="win-window w-80 bg-[#c0c0c0] shadow-2xl">
            <div className="win-titlebar flex items-center justify-between px-2 py-1">
              <span className="font-bold text-xs">
                Exporting {exportState.format.toUpperCase()} Animation
              </span>
              <button
                type="button"
                className="win-button w-4 h-3.5 text-[10px] leading-none"
                onClick={() => setExportState((prev) => ({ ...prev, open: false }))}
              >
                ✕
              </button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <div className="text-3xl animate-bounce">💾</div>
                <div className="flex flex-col">
                  <span className="font-bold text-xs">
                    {exportState.completed
                      ? 'Export Complete!'
                      : `Encoding frame ${exportState.currentFrame} of ${exportState.totalFrames}...`}
                  </span>
                  <span className="text-[11px] text-gray-700">
                    {exportState.completed
                      ? 'File downloaded successfully.'
                      : 'Compressing frames...'}
                  </span>
                </div>
              </div>

              {/* Chunked Progress Bar */}
              <div className="win-inset p-1 bg-white h-6 flex items-center overflow-hidden">
                <div className="flex h-full w-full">
                  {Array.from({ length: 20 }).map((_, idx) => {
                    const blockThreshold = (idx / 20) * 100;
                    const isFilled = exportState.progress >= blockThreshold;
                    return (
                      <div
                        key={idx}
                        className={`h-full flex-1 mr-0.5 ${
                          isFilled ? 'bg-[#000080]' : 'bg-transparent'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-between items-center text-xs">
                <span className="font-mono">{exportState.progress}%</span>
                {exportState.completed ? (
                  <button
                    type="button"
                    className="win-button px-4 py-1 font-bold"
                    onClick={() => setExportState((prev) => ({ ...prev, open: false }))}
                  >
                    OK
                  </button>
                ) : (
                  <button
                    type="button"
                    className="win-button px-4 py-1"
                    onClick={() => setExportState((prev) => ({ ...prev, open: false }))}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* About Dialog */}
      {aboutDialogOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="win-window w-96 bg-[#c0c0c0] shadow-2xl">
            <div className="win-titlebar flex items-center justify-between px-2 py-1">
              <span className="font-bold text-xs">About Flipbook Studio '95</span>
              <button
                type="button"
                className="win-button w-4 h-3.5 text-[10px] leading-none"
                onClick={() => setAboutDialogOpen(false)}
              >
                ✕
              </button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <div className="text-4xl">🎬</div>
                <div>
                  <h3 className="font-bold text-sm">Flipbook Studio '95</h3>
                  <p className="text-[11px] text-gray-700">Version 4.0 for Windows</p>
                </div>
              </div>
              <div className="win-inset p-2 bg-white text-xs leading-relaxed">
                Nostalgic frame-by-frame 2D animation app with onion skinning, filmstrip timeline,
                synthesized Web Audio sound effects, and animated GIF & WebM export.
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  className="win-button px-5 py-1 font-bold"
                  onClick={() => {
                    soundFx.playClick();
                    setAboutDialogOpen(false);
                  }}
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Help Dialog */}
      {helpDialogOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="win-window w-104 bg-[#c0c0c0] shadow-2xl">
            <div className="win-titlebar flex items-center justify-between px-2 py-1">
              <span className="font-bold text-xs">Flipbook Animation Tips</span>
              <button
                type="button"
                className="win-button w-4 h-3.5 text-[10px] leading-none"
                onClick={() => setHelpDialogOpen(false)}
              >
                ✕
              </button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="win-inset p-3 bg-white text-xs space-y-2 max-h-72 overflow-y-auto">
                <div className="font-bold text-[#000080]">✨ Key Flipbook Principles:</div>
                <p><strong>1. Squash and Stretch:</strong> When an object moves fast or lands, squash it wide! When speeding up, stretch it long.</p>
                <p><strong>2. Onion Skinning (👻):</strong> See the ghost of your previous frame to align your drawings cleanly.</p>
                <p><strong>3. Duplicate Frame (D):</strong> Copy the current frame, then make slight adjustments for smooth movement.</p>
                <p><strong>4. Recommended Speed:</strong> 8 to 12 FPS gives that classic hand-drawn flipbook feel.</p>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  className="win-button px-5 py-1 font-bold"
                  onClick={() => {
                    soundFx.playClick();
                    setHelpDialogOpen(false);
                  }}
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Shortcuts Dialog */}
      {shortcutsDialogOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="win-window w-96 bg-[#c0c0c0] shadow-2xl">
            <div className="win-titlebar flex items-center justify-between px-2 py-1">
              <span className="font-bold text-xs">Keyboard Shortcuts</span>
              <button
                type="button"
                className="win-button w-4 h-3.5 text-[10px] leading-none"
                onClick={() => setShortcutsDialogOpen(false)}
              >
                ✕
              </button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="win-inset p-2 bg-white text-xs space-y-1">
                <div className="flex justify-between py-0.5"><span>Play / Pause:</span><span className="font-mono bg-gray-100 px-1">Space</span></div>
                <div className="flex justify-between py-0.5"><span>Prev / Next Frame:</span><span className="font-mono bg-gray-100 px-1">[ and ]</span></div>
                <div className="flex justify-between py-0.5"><span>New Frame:</span><span className="font-mono bg-gray-100 px-1">N</span></div>
                <div className="flex justify-between py-0.5"><span>Duplicate Frame:</span><span className="font-mono bg-gray-100 px-1">D</span></div>
                <div className="flex justify-between py-0.5"><span>Brush / Rubber:</span><span className="font-mono bg-gray-100 px-1">B / E</span></div>
                <div className="flex justify-between py-0.5"><span>Hand (Select & Move):</span><span className="font-mono bg-gray-100 px-1">H / M</span></div>
                <div className="flex justify-between py-0.5"><span>Select All Artwork:</span><span className="font-mono bg-gray-100 px-1">Ctrl+A</span></div>
                <div className="flex justify-between py-0.5"><span>Drop / Nudge Object:</span><span className="font-mono bg-gray-100 px-1">Enter / Arrows</span></div>
                <div className="flex justify-between py-0.5"><span>Onion Skin:</span><span className="font-mono bg-gray-100 px-1">O</span></div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  className="win-button px-5 py-1 font-bold"
                  onClick={() => {
                    soundFx.playClick();
                    setShortcutsDialogOpen(false);
                  }}
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Start Menu */}
      {startMenuOpen && (
        <div
          id="start-menu"
          className="win-window absolute bottom-7 left-0 w-60 bg-[#c0c0c0] shadow-2xl flex flex-row z-50"
        >
          <div className="w-8 bg-gradient-to-t from-[#000080] to-[#1084d0] flex items-end justify-center pb-2 select-none">
            <span
              className="font-retro-pixel text-white font-bold text-base tracking-widest uppercase transform -rotate-90 origin-bottom-left whitespace-nowrap mb-6 ml-5"
              style={{ textShadow: '1px 1px 0px #000' }}
            >
              Windows 95
            </span>
          </div>

          <div className="flex-1 py-1 flex flex-col text-xs">
            <div
              className="px-3 py-1.5 hover:bg-[#000080] hover:text-white cursor-pointer flex items-center gap-2.5 font-bold"
              onClick={() => {
                setStartMenuOpen(false);
                setNewCanvasDialogOpen(true);
              }}
            >
              <span className="text-base">📄</span>
              <span>New Blank Canvas...</span>
            </div>

            <div className="border-t border-[#808080] my-1"></div>

            <div className="px-3 pt-1 pb-0.5 text-[10px] font-bold uppercase text-gray-600 tracking-wide">
              Samples
            </div>

            <div
              className="px-3 py-1.5 hover:bg-[#000080] hover:text-white cursor-pointer flex items-center gap-2.5"
              onClick={() => {
                setStartMenuOpen(false);
                loadPreset('ball');
              }}
            >
              <span className="text-base">⚽</span>
              <span>Sample: Bouncing Ball</span>
            </div>

            <div
              className="px-3 py-1.5 hover:bg-[#000080] hover:text-white cursor-pointer flex items-center gap-2.5"
              onClick={() => {
                setStartMenuOpen(false);
                loadPreset('stickman');
              }}
            >
              <span className="text-base">🏃</span>
              <span>Sample: Stickman</span>
            </div>

            <div className="border-t border-[#808080] my-1"></div>

            <div
              className="px-3 py-1.5 hover:bg-[#000080] hover:text-white cursor-pointer flex items-center gap-2.5"
              onClick={() => {
                setStartMenuOpen(false);
                handleExportGif();
              }}
            >
              <span className="text-base">🎞</span>
              <span>Export GIF...</span>
            </div>

            <div
              className="px-3 py-1.5 hover:bg-[#000080] hover:text-white cursor-pointer flex items-center gap-2.5"
              onClick={() => {
                setStartMenuOpen(false);
                handleExportStandaloneHtml();
              }}
            >
              <span className="text-base">💾</span>
              <span>Standalone HTML...</span>
            </div>

            <div className="border-t border-[#808080] my-1"></div>

            <div
              className="px-3 py-1.5 hover:bg-[#000080] hover:text-white cursor-pointer flex items-center gap-2.5"
              onClick={() => {
                soundFx.isMuted = !soundFx.isMuted;
                setIsMuted(soundFx.isMuted);
                soundFx.playClick();
                setStartMenuOpen(false);
              }}
            >
              <span className="text-base">{isMuted ? '🔇' : '🔊'}</span>
              <span>Sound: {isMuted ? 'Muted' : 'On'}</span>
            </div>

            <div
              className="px-3 py-1.5 hover:bg-[#000080] hover:text-white cursor-pointer flex items-center gap-2.5"
              onClick={() => {
                setStartMenuOpen(false);
                setHelpDialogOpen(true);
              }}
            >
              <span className="text-base">❓</span>
              <span>Help & Tips...</span>
            </div>
          </div>
        </div>
      )}

      {/* Taskbar */}
      <div className="win-taskbar absolute bottom-0 left-0 right-0 h-7 bg-[#c0c0c0] border-t-2 border-white flex items-center justify-between px-1 z-40 select-none">
        <div className="flex items-center gap-1">
          <button
            id="start-btn"
            type="button"
            className={`win-button h-5.5 px-1.5 flex items-center gap-1 font-bold text-xs ${
              startMenuOpen ? 'active' : ''
            }`}
            onClick={() => {
              soundFx.playClick();
              setStartMenuOpen((o) => !o);
            }}
          >
            <div className="flex flex-col gap-0.5 w-3.5 h-3">
              <div className="flex gap-0.5 h-1.5">
                <span className="w-1.5 h-1.5 bg-[#e74c3c]"></span>
                <span className="w-1.5 h-1.5 bg-[#2ecc71]"></span>
              </div>
              <div className="flex gap-0.5 h-1.5">
                <span className="w-1.5 h-1.5 bg-[#3498db]"></span>
                <span className="w-1.5 h-1.5 bg-[#f1c40f]"></span>
              </div>
            </div>
            <span>Start</span>
          </button>

          <button
            type="button"
            className={`win-button h-5.5 px-2 flex items-center gap-1.5 text-xs max-w-48 truncate ${
              isWindowActive ? 'active font-bold' : ''
            }`}
            onClick={() => {
              soundFx.playClick();
              setIsWindowActive(true);
            }}
          >
            <span>🎬</span>
            <span className="truncate">Flipbook Studio</span>
          </button>
        </div>

        <div className="win-inset px-2 py-0.5 h-5.5 flex items-center gap-2 bg-[#c0c0c0]">
          <button
            type="button"
            className="cursor-pointer text-xs focus:outline-none"
            onClick={() => {
              soundFx.isMuted = !soundFx.isMuted;
              setIsMuted(soundFx.isMuted);
              soundFx.playClick();
            }}
            title={isMuted ? 'Unmute' : 'Mute'}
          >
            {isMuted ? '🔇' : '🔊'}
          </button>

          <span className="font-mono text-xs font-semibold text-gray-800">
            {clockStr || '12:00 PM'}
          </span>
        </div>
      </div>
    </div>
  );
}
