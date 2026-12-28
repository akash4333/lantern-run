import { PLAYER } from './constants.js';

function isFiniteNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function rectsOverlap(a, b) {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

function pointInRect(px, py, r, pad = 0) {
  return (
    px >= r.x - pad &&
    px <= r.x + r.w + pad &&
    py >= r.y - pad &&
    py <= r.y + r.h + pad
  );
}

export const LEVELS = [
  {
    id: 0,
    name: 'Dawn Terrace',
    subtitle: 'Follow the warm lanterns into the morning',
    theme: {
      skyTop: '#2c3e6b',
      skyMid: '#8a5d7c',
      skyBottom: '#f0b27a',
      horizonGlow: '#ffd89b',
      mountainFar: '#594a6f',
      mountainNear: '#3b3352',
      cloudColor: 'rgba(255, 224, 194, 0.34)',
      sunColor: '#ffe7b3',
      sunX: 0.72,
      sunY: 0.42,
      groundTop: '#8db580',
      groundFill: '#2b2838',
      groundEdge: '#4f4863',
      accent: '#ffbe63',
      starAlpha: 0.22,
    },
    width: 2300,
    height: 540,
    parTime: 34,
    spawn: { x: 80, y: 406 },
    exit: { x: 2195, y: 218, w: 48, h: 72 },
    solids: [
      { x: 0, y: 440, w: 380, h: 100 },
      { x: 490, y: 410, w: 280, h: 130 },
      { x: 885, y: 410, w: 360, h: 130 },
      { x: 1435, y: 410, w: 270, h: 130 },
      { x: 1715, y: 290, w: 240, h: 48 },
      { x: 2120, y: 290, w: 180, h: 250 },
    ],
    oneWays: [
      { x: 560, y: 335, w: 120, h: 14 },
    ],
    movingPlatforms: [],
    crumblingPlatforms: [
      { id: 'l0_c0', x: 2000, y: 290, w: 72, h: 18, delay: 0.55, respawn: 2.2 },
    ],
    bouncePads: [
      { id: 'l0_b0', x: 1625, y: 396, w: 48, h: 14, power: 690 },
    ],
    spikes: [
      { x: 1030, y: 392, w: 56, h: 18, dir: 'up' },
    ],
    wisps: [],
    lanterns: [
      { id: 'l0_lat0', x: 215, y: 398 },
      { id: 'l0_lat1', x: 435, y: 366 },
      { id: 'l0_lat2', x: 620, y: 295 },
      { id: 'l0_lat3', x: 1058, y: 334 },
      { id: 'l0_lat4', x: 1340, y: 366 },
      { id: 'l0_lat5', x: 1835, y: 242 },
      { id: 'l0_lat6', x: 2036, y: 242 },
    ],
    checkpoints: [
      { id: 'l0_cp0', x: 1515, y: 356, w: 32, h: 54 },
    ],
  },
  {
    id: 1,
    name: 'Windmill Bridge',
    subtitle: 'Ride the gusts across twilight timber',
    theme: {
      skyTop: '#162c4e',
      skyMid: '#2e5f87',
      skyBottom: '#8fb9cf',
      horizonGlow: '#d7ecf4',
      mountainFar: '#315473',
      mountainNear: '#21374d',
      cloudColor: 'rgba(218, 240, 250, 0.30)',
      sunColor: '#e8f6ff',
      sunX: 0.28,
      sunY: 0.34,
      groundTop: '#6ec4a7',
      groundFill: '#1d2d3d',
      groundEdge: '#3e5970',
      accent: '#7fe3d1',
      starAlpha: 0.45,
    },
    width: 2640,
    height: 580,
    parTime: 44,
    spawn: { x: 70, y: 426 },
    exit: { x: 2538, y: 208, w: 48, h: 72 },
    solids: [
      { x: 0, y: 460, w: 300, h: 120 },
      { x: 720, y: 415, w: 320, h: 165 },
      { x: 1425, y: 365, w: 260, h: 215 },
      { x: 1720, y: 445, w: 260, h: 135 },
      { x: 2195, y: 280, w: 220, h: 300 },
      { x: 2475, y: 280, w: 165, h: 300 },
    ],
    oneWays: [
      { x: 805, y: 342, w: 150, h: 14 },
      { x: 1730, y: 315, w: 110, h: 14 },
    ],
    movingPlatforms: [
      { id: 'l1_m0', x: 1085, y: 405, w: 96, h: 18, endX: 1270, endY: 365, speed: 105, pause: 0.45 },
      { id: 'l1_m1', x: 2045, y: 385, w: 96, h: 18, endX: 2045, endY: 255, speed: 95, pause: 0.5 },
    ],
    crumblingPlatforms: [
      { id: 'l1_c0', x: 390, y: 440, w: 80, h: 18, delay: 0.5, respawn: 2.0 },
      { id: 'l1_c1', x: 555, y: 415, w: 80, h: 18, delay: 0.5, respawn: 2.0 },
      { id: 'l1_c2', x: 1900, y: 295, w: 80, h: 18, delay: 0.5, respawn: 2.0 },
    ],
    bouncePads: [
      { id: 'l1_b0', x: 1920, y: 431, w: 46, h: 14, power: 690 },
    ],
    spikes: [
      { x: 1820, y: 427, w: 56, h: 18, dir: 'up' },
    ],
    wisps: [
      { id: 'l1_w0', x: 880, y: 382, r: 13, minX: 760, maxX: 1000, speed: 95, bobAmp: 6, bobFreq: 3.2 },
      { id: 'l1_w1', x: 2305, y: 247, r: 13, minX: 2225, maxX: 2385, speed: 105, bobAmp: 5, bobFreq: 3.8 },
    ],
    lanterns: [
      { id: 'l1_lat0', x: 210, y: 416 },
      { id: 'l1_lat1', x: 512, y: 368 },
      { id: 'l1_lat2', x: 880, y: 298 },
      { id: 'l1_lat3', x: 1225, y: 315 },
      { id: 'l1_lat4', x: 1940, y: 250 },
      { id: 'l1_lat5', x: 2093, y: 205 },
      { id: 'l1_lat6', x: 2305, y: 190 },
    ],
    checkpoints: [
      { id: 'l1_cp0', x: 1500, y: 311, w: 32, h: 54 },
    ],
  },
  {
    id: 2,
    name: 'Amber Cavern',
    subtitle: 'Spring through glowing stone arches',
    theme: {
      skyTop: '#16132b',
      skyMid: '#31234d',
      skyBottom: '#8c4b3c',
      horizonGlow: '#f29f4b',
      mountainFar: '#2c1f40',
      mountainNear: '#1e1630',
      cloudColor: 'rgba(247, 174, 106, 0.18)',
      sunColor: '#ffc970',
      sunX: 0.56,
      sunY: 0.52,
      groundTop: '#e0a95c',
      groundFill: '#241c30',
      groundEdge: '#543c5e',
      accent: '#ffae42',
      starAlpha: 0.58,
    },
    width: 2640,
    height: 640,
    parTime: 50,
    spawn: { x: 70, y: 486 },
    exit: { x: 2520, y: 158, w: 48, h: 72 },
    solids: [
      { x: 0, y: 520, w: 300, h: 120 },
      { x: 345, y: 405, w: 200, h: 235 },
      { x: 615, y: 280, w: 180, h: 42 },
      { x: 1150, y: 380, w: 420, h: 260 },
      { x: 1230, y: 0, w: 320, h: 135 },
      { x: 1650, y: 400, w: 230, h: 240 },
      { x: 1965, y: 320, w: 115, h: 320 },
      { x: 2155, y: 230, w: 165, h: 410 },
      { x: 2445, y: 230, w: 195, h: 410 },
    ],
    oneWays: [
      { x: 2180, y: 158, w: 115, h: 14 },
    ],
    movingPlatforms: [],
    crumblingPlatforms: [
      { id: 'l2_c0', x: 895, y: 340, w: 72, h: 18, delay: 0.5, respawn: 2.0 },
    ],
    bouncePads: [
      { id: 'l2_b0', x: 235, y: 506, w: 46, h: 14, power: 690 },
      { id: 'l2_b1', x: 485, y: 391, w: 46, h: 14, power: 710 },
      { id: 'l2_b2', x: 1815, y: 386, w: 46, h: 14, power: 720 },
      { id: 'l2_b3', x: 2005, y: 306, w: 46, h: 14, power: 720 },
    ],
    spikes: [
      { x: 1245, y: 362, w: 48, h: 18, dir: 'up' },
      { x: 1385, y: 362, w: 48, h: 18, dir: 'up' },
      { x: 1310, y: 135, w: 48, h: 18, dir: 'down' },
    ],
    wisps: [
      { id: 'l2_w0', x: 2235, y: 197, r: 13, minX: 2175, maxX: 2295, speed: 100, bobAmp: 5, bobFreq: 3.5 },
    ],
    lanterns: [
      { id: 'l2_lat0', x: 200, y: 472 },
      { id: 'l2_lat1', x: 445, y: 355 },
      { id: 'l2_lat2', x: 705, y: 232 },
      { id: 'l2_lat3', x: 931, y: 292 },
      { id: 'l2_lat4', x: 1339, y: 332 },
      { id: 'l2_lat5', x: 2028, y: 242 },
      { id: 'l2_lat6', x: 2237, y: 116 },
      { id: 'l2_lat7', x: 2382, y: 188 },
    ],
    checkpoints: [
      { id: 'l2_cp0', x: 1715, y: 346, w: 32, h: 54 },
    ],
  },
  {
    id: 3,
    name: 'Sky Citadel',
    subtitle: 'Ascend beneath the starlit aurora',
    theme: {
      skyTop: '#0d1026',
      skyMid: '#1c2b59',
      skyBottom: '#3e5e7a',
      horizonGlow: '#78f0c8',
      mountainFar: '#1b2647',
      mountainNear: '#121933',
      cloudColor: 'rgba(130, 240, 210, 0.16)',
      sunColor: '#e9f7ff',
      sunX: 0.78,
      sunY: 0.24,
      groundTop: '#8fe6d8',
      groundFill: '#181d36',
      groundEdge: '#434d7a',
      accent: '#82ffd9',
      starAlpha: 0.92,
    },
    width: 2880,
    height: 640,
    parTime: 58,
    spawn: { x: 64, y: 466 },
    exit: { x: 2755, y: 153, w: 48, h: 72 },
    solids: [
      { x: 0, y: 500, w: 280, h: 140 },
      { x: 805, y: 395, w: 290, h: 245 },
      { x: 1155, y: 270, w: 180, h: 36 },
      { x: 1635, y: 310, w: 250, h: 330 },
      { x: 1955, y: 360, w: 330, h: 280 },
      { x: 2655, y: 225, w: 225, h: 415 },
    ],
    oneWays: [
      { x: 2045, y: 286, w: 150, h: 14 },
    ],
    movingPlatforms: [
      { id: 'l3_m0', x: 480, y: 465, w: 92, h: 18, endX: 660, endY: 395, speed: 120, pause: 0.4 },
      { id: 'l3_m1', x: 2335, y: 275, w: 92, h: 18, endX: 2465, endY: 225, speed: 110, pause: 0.4 },
    ],
    crumblingPlatforms: [
      { id: 'l3_c0', x: 360, y: 480, w: 74, h: 18, delay: 0.45, respawn: 2.0 },
      { id: 'l3_c1', x: 1495, y: 270, w: 72, h: 18, delay: 0.45, respawn: 1.9 },
    ],
    bouncePads: [
      { id: 'l3_b0', x: 1025, y: 381, w: 46, h: 14, power: 710 },
      { id: 'l3_b1', x: 2220, y: 346, w: 46, h: 14, power: 710 },
    ],
    spikes: [
      { x: 915, y: 377, w: 44, h: 18, dir: 'up' },
    ],
    wisps: [
      { id: 'l3_w0', x: 2120, y: 326, r: 13, minX: 1995, maxX: 2245, speed: 120, bobAmp: 6, bobFreq: 4.0 },
      { id: 'l3_w1', x: 1415, y: 198, r: 12, minX: 1365, maxX: 1465, speed: 85, bobAmp: 10, bobFreq: 2.8 },
    ],
    lanterns: [
      { id: 'l3_lat0', x: 200, y: 454 },
      { id: 'l3_lat1', x: 615, y: 365 },
      { id: 'l3_lat2', x: 937, y: 308 },
      { id: 'l3_lat3', x: 1245, y: 222 },
      { id: 'l3_lat4', x: 1531, y: 222 },
      { id: 'l3_lat5', x: 2120, y: 242 },
      { id: 'l3_lat6', x: 2445, y: 180 },
      { id: 'l3_lat7', x: 2606, y: 175 },
    ],
    checkpoints: [
      { id: 'l3_cp0', x: 1730, y: 256, w: 32, h: 54 },
    ],
  },
  {
    id: 4,
    name: 'Lantern Hollow',
    subtitle: 'Weave through jade fireflies and mossy stone',
    theme: {
      skyTop: '#0d2122',
      skyMid: '#1d4542',
      skyBottom: '#5a8f7b',
      horizonGlow: '#a8f0c6',
      mountainFar: '#1b3b3a',
      mountainNear: '#122928',
      cloudColor: 'rgba(155, 232, 198, 0.20)',
      sunColor: '#e2ffeb',
      sunX: 0.34,
      sunY: 0.36,
      groundTop: '#6fd694',
      groundFill: '#172624',
      groundEdge: '#32594d',
      accent: '#82f7b0',
      starAlpha: 0.55,
    },
    width: 2720,
    height: 620,
    parTime: 54,
    spawn: { x: 70, y: 456 },
    exit: { x: 2610, y: 213, w: 48, h: 72 },
    solids: [
      { x: 0, y: 490, w: 280, h: 130 },
      { x: 825, y: 405, w: 360, h: 215 },
      { x: 1295, y: 380, w: 260, h: 240 },
      { x: 1620, y: 260, w: 230, h: 42 },
      { x: 2015, y: 285, w: 310, h: 335 },
      { x: 2545, y: 285, w: 175, h: 335 },
    ],
    oneWays: [
      { x: 880, y: 332, w: 110, h: 14 },
      { x: 1030, y: 276, w: 115, h: 14 },
      { x: 2105, y: 212, w: 130, h: 14 },
    ],
    movingPlatforms: [],
    crumblingPlatforms: [
      { id: 'l4_c0', x: 360, y: 465, w: 76, h: 18, delay: 0.52, respawn: 2.0 },
      { id: 'l4_c1', x: 516, y: 435, w: 76, h: 18, delay: 0.52, respawn: 2.0 },
      { id: 'l4_c2', x: 672, y: 405, w: 76, h: 18, delay: 0.52, respawn: 2.0 },
      { id: 'l4_c3', x: 2400, y: 285, w: 72, h: 18, delay: 0.5, respawn: 2.0 },
    ],
    bouncePads: [
      { id: 'l4_b0', x: 1490, y: 366, w: 46, h: 14, power: 700 },
    ],
    spikes: [
      { x: 1710, y: 242, w: 48, h: 18, dir: 'up' },
    ],
    wisps: [
      { id: 'l4_w0', x: 1005, y: 372, r: 13, minX: 865, maxX: 1145, speed: 100, bobAmp: 5, bobFreq: 3.4 },
      { id: 'l4_w1', x: 2170, y: 252, r: 13, minX: 2055, maxX: 2285, speed: 108, bobAmp: 6, bobFreq: 3.6 },
    ],
    lanterns: [
      { id: 'l4_lat0', x: 205, y: 444 },
      { id: 'l4_lat1', x: 476, y: 392 },
      { id: 'l4_lat2', x: 935, y: 286 },
      { id: 'l4_lat3', x: 1087, y: 232 },
      { id: 'l4_lat4', x: 1734, y: 188 },
      { id: 'l4_lat5', x: 1932, y: 215 },
      { id: 'l4_lat6', x: 2170, y: 168 },
      { id: 'l4_lat7', x: 2436, y: 236 },
    ],
    checkpoints: [
      { id: 'l4_cp0', x: 1390, y: 326, w: 32, h: 54 },
    ],
  },
  {
    id: 5,
    name: 'Frostspire Pass',
    subtitle: 'Ascend the shimmering glacier lifts',
    theme: {
      skyTop: '#161b3a',
      skyMid: '#374c7d',
      skyBottom: '#a7bdd9',
      horizonGlow: '#e6e8ff',
      mountainFar: '#414f78',
      mountainNear: '#273254',
      cloudColor: 'rgba(232, 236, 255, 0.28)',
      sunColor: '#f5f0ff',
      sunX: 0.64,
      sunY: 0.30,
      groundTop: '#bfe4f7',
      groundFill: '#1e2740',
      groundEdge: '#5c7399',
      accent: '#b7c8ff',
      starAlpha: 0.72,
    },
    width: 2920,
    height: 660,
    parTime: 58,
    spawn: { x: 70, y: 486 },
    exit: { x: 2810, y: 163, w: 48, h: 72 },
    solids: [
      { x: 0, y: 520, w: 280, h: 140 },
      { x: 695, y: 390, w: 300, h: 270 },
      { x: 1085, y: 455, w: 120, h: 205 },
      { x: 1280, y: 350, w: 120, h: 310 },
      { x: 1475, y: 255, w: 260, h: 405 },
      { x: 2125, y: 295, w: 290, h: 365 },
      { x: 2745, y: 235, w: 175, h: 425 },
    ],
    oneWays: [
      { x: 2195, y: 222, w: 140, h: 14 },
    ],
    movingPlatforms: [
      { id: 'l5_m0', x: 340, y: 500, w: 96, h: 18, endX: 540, endY: 390, speed: 108, pause: 0.45 },
      { id: 'l5_m1', x: 1965, y: 425, w: 96, h: 18, endX: 1965, endY: 255, speed: 105, pause: 0.45 },
      { id: 'l5_m2', x: 2470, y: 300, w: 92, h: 18, endX: 2600, endY: 235, speed: 115, pause: 0.4 },
    ],
    crumblingPlatforms: [
      { id: 'l5_c0', x: 1825, y: 315, w: 76, h: 18, delay: 0.48, respawn: 1.9 },
    ],
    bouncePads: [
      { id: 'l5_b0', x: 1122, y: 441, w: 46, h: 14, power: 710 },
      { id: 'l5_b1', x: 1317, y: 336, w: 46, h: 14, power: 720 },
    ],
    spikes: [
      { x: 775, y: 372, w: 46, h: 18, dir: 'up' },
      { x: 895, y: 372, w: 46, h: 18, dir: 'up' },
    ],
    wisps: [
      { id: 'l5_w0', x: 2270, y: 262, r: 13, minX: 2165, maxX: 2375, speed: 112, bobAmp: 5, bobFreq: 3.6 },
    ],
    lanterns: [
      { id: 'l5_lat0', x: 205, y: 472 },
      { id: 'l5_lat1', x: 488, y: 398 },
      { id: 'l5_lat2', x: 858, y: 332 },
      { id: 'l5_lat3', x: 1340, y: 292 },
      { id: 'l5_lat4', x: 1863, y: 268 },
      { id: 'l5_lat5', x: 2013, y: 208 },
      { id: 'l5_lat6', x: 2265, y: 178 },
      { id: 'l5_lat7', x: 2580, y: 195 },
    ],
    checkpoints: [
      { id: 'l5_cp0', x: 1580, y: 201, w: 32, h: 54 },
    ],
  },
  {
    id: 6,
    name: 'Crimson Belfry',
    subtitle: 'Sprint the velvet spires before sunset fades',
    theme: {
      skyTop: '#240f2c',
      skyMid: '#6e2647',
      skyBottom: '#e87855',
      horizonGlow: '#ffc285',
      mountainFar: '#4c1e3c',
      mountainNear: '#2f142b',
      cloudColor: 'rgba(255, 168, 128, 0.24)',
      sunColor: '#ffd4a3',
      sunX: 0.48,
      sunY: 0.48,
      groundTop: '#f09473',
      groundFill: '#241428',
      groundEdge: '#5e2f52',
      accent: '#ff8e6b',
      starAlpha: 0.50,
    },
    width: 2960,
    height: 680,
    parTime: 62,
    spawn: { x: 70, y: 506 },
    exit: { x: 2840, y: 178, w: 48, h: 72 },
    solids: [
      { x: 0, y: 540, w: 280, h: 140 },
      { x: 345, y: 410, w: 190, h: 40 },
      { x: 610, y: 285, w: 420, h: 44 },
      { x: 710, y: 0, w: 220, h: 105 },
      { x: 1425, y: 375, w: 260, h: 305 },
      { x: 1760, y: 395, w: 490, h: 285 },
      { x: 2405, y: 375, w: 130, h: 305 },
      { x: 2765, y: 250, w: 195, h: 430 },
    ],
    oneWays: [
      { x: 1845, y: 322, w: 115, h: 14 },
      { x: 2055, y: 288, w: 120, h: 14 },
    ],
    movingPlatforms: [],
    crumblingPlatforms: [
      { id: 'l6_c0', x: 1110, y: 315, w: 72, h: 18, delay: 0.45, respawn: 1.9 },
      { id: 'l6_c1', x: 1265, y: 345, w: 72, h: 18, delay: 0.45, respawn: 1.9 },
      { id: 'l6_c2', x: 2595, y: 250, w: 74, h: 18, delay: 0.45, respawn: 1.9 },
    ],
    bouncePads: [
      { id: 'l6_b0', x: 225, y: 526, w: 46, h: 14, power: 710 },
      { id: 'l6_b1', x: 475, y: 396, w: 46, h: 14, power: 720 },
      { id: 'l6_b2', x: 2448, y: 361, w: 46, h: 14, power: 730 },
    ],
    spikes: [
      { x: 720, y: 267, w: 48, h: 18, dir: 'up' },
      { x: 865, y: 267, w: 48, h: 18, dir: 'up' },
      { x: 796, y: 105, w: 48, h: 18, dir: 'down' },
    ],
    wisps: [
      { id: 'l6_w0', x: 1885, y: 362, r: 13, minX: 1800, maxX: 1970, speed: 108, bobAmp: 5, bobFreq: 3.6 },
      { id: 'l6_w1', x: 2115, y: 362, r: 13, minX: 2030, maxX: 2200, speed: 116, bobAmp: 6, bobFreq: 4.0 },
    ],
    lanterns: [
      { id: 'l6_lat0', x: 205, y: 492 },
      { id: 'l6_lat1', x: 440, y: 362 },
      { id: 'l6_lat2', x: 816, y: 225 },
      { id: 'l6_lat3', x: 1223, y: 292 },
      { id: 'l6_lat4', x: 1902, y: 278 },
      { id: 'l6_lat5', x: 2115, y: 244 },
      { id: 'l6_lat6', x: 2328, y: 332 },
      { id: 'l6_lat7', x: 2632, y: 202 },
    ],
    checkpoints: [
      { id: 'l6_cp0', x: 1530, y: 321, w: 32, h: 54 },
    ],
  },
  {
    id: 7,
    name: 'Starlight Sanctum',
    subtitle: 'The final ascent beneath cosmic aurora',
    theme: {
      skyTop: '#07091a',
      skyMid: '#1f1947',
      skyBottom: '#593373',
      horizonGlow: '#f2a8ff',
      mountainFar: '#1d1c42',
      mountainNear: '#11102a',
      cloudColor: 'rgba(235, 165, 255, 0.16)',
      sunColor: '#fff2c2',
      sunX: 0.76,
      sunY: 0.22,
      groundTop: '#f5c76e',
      groundFill: '#121029',
      groundEdge: '#4f3d7a',
      accent: '#f7b2ff',
      starAlpha: 0.98,
    },
    width: 3160,
    height: 680,
    parTime: 68,
    spawn: { x: 70, y: 506 },
    exit: { x: 3040, y: 168, w: 48, h: 72 },
    solids: [
      { x: 0, y: 540, w: 280, h: 140 },
      { x: 830, y: 390, w: 300, h: 290 },
      { x: 1190, y: 270, w: 230, h: 38 },
      { x: 1585, y: 300, w: 255, h: 380 },
      { x: 2085, y: 405, w: 125, h: 275 },
      { x: 2450, y: 270, w: 310, h: 410 },
      { x: 2965, y: 240, w: 195, h: 440 },
    ],
    oneWays: [
      { x: 1250, y: 196, w: 115, h: 14 },
      { x: 2625, y: 196, w: 105, h: 14 },
    ],
    movingPlatforms: [
      { id: 'l7_m0', x: 485, y: 490, w: 92, h: 18, endX: 675, endY: 390, speed: 120, pause: 0.35 },
      { id: 'l7_m1', x: 2295, y: 355, w: 94, h: 18, endX: 2295, endY: 225, speed: 115, pause: 0.4 },
    ],
    crumblingPlatforms: [
      { id: 'l7_c0', x: 355, y: 515, w: 72, h: 18, delay: 0.45, respawn: 1.9 },
      { id: 'l7_c1', x: 1920, y: 350, w: 72, h: 18, delay: 0.45, respawn: 1.9 },
      { id: 'l7_c2', x: 2825, y: 270, w: 72, h: 18, delay: 0.45, respawn: 1.9 },
    ],
    bouncePads: [
      { id: 'l7_b0', x: 1055, y: 376, w: 46, h: 14, power: 720 },
      { id: 'l7_b1', x: 2124, y: 391, w: 46, h: 14, power: 730 },
    ],
    spikes: [
      { x: 925, y: 372, w: 48, h: 18, dir: 'up' },
      { x: 2535, y: 252, w: 44, h: 18, dir: 'up' },
    ],
    wisps: [
      { id: 'l7_w0', x: 1305, y: 237, r: 12, minX: 1220, maxX: 1390, speed: 112, bobAmp: 5, bobFreq: 3.8 },
      { id: 'l7_w1', x: 2675, y: 237, r: 12, minX: 2605, maxX: 2735, speed: 110, bobAmp: 5, bobFreq: 3.9 },
    ],
    lanterns: [
      { id: 'l7_lat0', x: 205, y: 492 },
      { id: 'l7_lat1', x: 625, y: 395 },
      { id: 'l7_lat2', x: 949, y: 315 },
      { id: 'l7_lat3', x: 1307, y: 152 },
      { id: 'l7_lat4', x: 1502, y: 230 },
      { id: 'l7_lat5', x: 2147, y: 302 },
      { id: 'l7_lat6', x: 2342, y: 175 },
      { id: 'l7_lat7', x: 2677, y: 152 },
      { id: 'l7_lat8', x: 2861, y: 220 },
    ],
    checkpoints: [
      { id: 'l7_cp0', x: 1695, y: 246, w: 32, h: 54 },
    ],
  },
];

const VALID_SPIKE_DIRS = new Set(['up', 'down', 'left', 'right']);

export function validateLevel(level) {
  const errors = [];
  if (!level || typeof level !== 'object') {
    return { valid: false, errors: ['Level must be an object'] };
  }

  if (!isFiniteNum(level.id) || level.id < 0) errors.push('Invalid level id');
  if (typeof level.name !== 'string' || !level.name.trim()) errors.push('Missing level name');
  if (typeof level.subtitle !== 'string') errors.push('Missing level subtitle');
  if (!level.theme || typeof level.theme !== 'object') errors.push('Missing theme object');
  if (!isFiniteNum(level.width) || level.width <= 0) errors.push('Invalid level width');
  if (!isFiniteNum(level.height) || level.height <= 0) errors.push('Invalid level height');
  if (!isFiniteNum(level.parTime) || level.parTime <= 0) errors.push('Invalid parTime');

  const W = isFiniteNum(level.width) ? level.width : 0;
  const H = isFiniteNum(level.height) ? level.height : 0;

  const solids = Array.isArray(level.solids) ? level.solids : [];
  const oneWays = Array.isArray(level.oneWays) ? level.oneWays : [];
  const movingPlatforms = Array.isArray(level.movingPlatforms) ? level.movingPlatforms : [];
  const crumblingPlatforms = Array.isArray(level.crumblingPlatforms) ? level.crumblingPlatforms : [];
  const bouncePads = Array.isArray(level.bouncePads) ? level.bouncePads : [];
  const spikes = Array.isArray(level.spikes) ? level.spikes : [];
  const wisps = Array.isArray(level.wisps) ? level.wisps : [];
  const lanterns = Array.isArray(level.lanterns) ? level.lanterns : [];
  const checkpoints = Array.isArray(level.checkpoints) ? level.checkpoints : [];

  const seenIds = new Set();
  const trackId = (kind, id) => {
    if (typeof id !== 'string' || !id.trim()) {
      errors.push(`${kind} missing string id`);
      return;
    }
    if (seenIds.has(id)) {
      errors.push(`Duplicate id "${id}" in ${kind}`);
    } else {
      seenIds.add(id);
    }
  };

  const checkRect = (kind, idx, r) => {
    if (!r || !isFiniteNum(r.x) || !isFiniteNum(r.y) || !isFiniteNum(r.w) || !isFiniteNum(r.h)) {
      errors.push(`${kind}[${idx}] has non-finite geometry`);
      return false;
    }
    if (r.w <= 0 || r.h <= 0) {
      errors.push(`${kind}[${idx}] has non-positive dimensions (${r.w}x${r.h})`);
      return false;
    }
    if (r.x < 0 || r.y < 0 || r.x + r.w > W || r.y + r.h > H) {
      errors.push(`${kind}[${idx}] out of bounds (${r.x},${r.y},${r.w},${r.h}) in ${W}x${H}`);
      return false;
    }
    return true;
  };

  solids.forEach((s, i) => checkRect('solids', i, s));
  oneWays.forEach((o, i) => checkRect('oneWays', i, o));

  movingPlatforms.forEach((m, i) => {
    trackId(`movingPlatforms[${i}]`, m?.id);
    checkRect('movingPlatforms', i, m);
    if (!isFiniteNum(m?.endX) || !isFiniteNum(m?.endY)) {
      errors.push(`movingPlatforms[${i}] has invalid end coordinates`);
    } else if (m.endX < 0 || m.endY < 0 || m.endX + m.w > W || m.endY + m.h > H) {
      errors.push(`movingPlatforms[${i}] end position out of bounds`);
    }
    if (!isFiniteNum(m?.speed) || m.speed <= 0) {
      errors.push(`movingPlatforms[${i}] must have positive finite speed`);
    }
    if (!isFiniteNum(m?.pause) || m.pause < 0) {
      errors.push(`movingPlatforms[${i}] must have non-negative finite pause`);
    }
  });

  crumblingPlatforms.forEach((c, i) => {
    trackId(`crumblingPlatforms[${i}]`, c?.id);
    checkRect('crumblingPlatforms', i, c);
    if (!isFiniteNum(c?.delay) || c.delay <= 0) {
      errors.push(`crumblingPlatforms[${i}] must have positive delay`);
    }
    if (!isFiniteNum(c?.respawn) || c.respawn <= 0) {
      errors.push(`crumblingPlatforms[${i}] must have positive respawn`);
    }
  });

  bouncePads.forEach((b, i) => {
    trackId(`bouncePads[${i}]`, b?.id);
    checkRect('bouncePads', i, b);
    if (b?.power !== undefined && (!isFiniteNum(b.power) || b.power <= 0)) {
      errors.push(`bouncePads[${i}] must have positive power`);
    }
  });

  spikes.forEach((sp, i) => {
    checkRect('spikes', i, sp);
    if (!VALID_SPIKE_DIRS.has(sp?.dir)) {
      errors.push(`spikes[${i}] has invalid dir "${sp?.dir}"`);
    }
  });

  wisps.forEach((w, i) => {
    trackId(`wisps[${i}]`, w?.id);
    if (!w || !isFiniteNum(w.x) || !isFiniteNum(w.y) || !isFiniteNum(w.r) || w.r <= 0) {
      errors.push(`wisps[${i}] invalid position/radius`);
      return;
    }
    if (!isFiniteNum(w.minX) || !isFiniteNum(w.maxX) || w.minX >= w.maxX) {
      errors.push(`wisps[${i}] must satisfy minX < maxX`);
    } else if (w.minX < 0 || w.maxX > W) {
      errors.push(`wisps[${i}] patrol range out of horizontal bounds`);
    }
    if (!isFiniteNum(w.speed) || w.speed <= 0) {
      errors.push(`wisps[${i}] must have positive speed`);
    }
    if (!isFiniteNum(w.bobAmp) || w.bobAmp < 0 || !isFiniteNum(w.bobFreq) || w.bobFreq < 0) {
      errors.push(`wisps[${i}] must have valid non-negative bobAmp/bobFreq`);
    }
  });

  // Check spawn
  if (!level.spawn || !isFiniteNum(level.spawn.x) || !isFiniteNum(level.spawn.y)) {
    errors.push('Invalid spawn point');
  } else {
    const spawnRect = { x: level.spawn.x, y: level.spawn.y, w: PLAYER.WIDTH, h: PLAYER.HEIGHT };
    if (spawnRect.x < 0 || spawnRect.y < 0 || spawnRect.x + spawnRect.w > W || spawnRect.y + spawnRect.h > H) {
      errors.push('Spawn rectangle out of bounds');
    }
    for (const s of solids) {
      if (isFiniteNum(s.x) && rectsOverlap(spawnRect, s)) {
        errors.push('Spawn overlaps solid');
      }
    }
    for (const sp of spikes) {
      if (isFiniteNum(sp.x) && rectsOverlap(spawnRect, sp)) {
        errors.push('Spawn overlaps spike');
      }
    }
  }

  // Check exit
  if (checkRect('exit', 0, level.exit)) {
    for (const s of solids) {
      if (isFiniteNum(s.x) && rectsOverlap(level.exit, s)) {
        errors.push('Exit overlaps solid');
      }
    }
    for (const sp of spikes) {
      if (isFiniteNum(sp.x) && rectsOverlap(level.exit, sp)) {
        errors.push('Exit overlaps spike');
      }
    }
  }

  lanterns.forEach((l, i) => {
    trackId(`lanterns[${i}]`, l?.id);
    if (!l || !isFiniteNum(l.x) || !isFiniteNum(l.y)) {
      errors.push(`lanterns[${i}] invalid position`);
      return;
    }
    if (l.x < 0 || l.x > W || l.y < 0 || l.y > H) {
      errors.push(`lanterns[${i}] out of bounds`);
    }
    for (const s of solids) {
      if (isFiniteNum(s.x) && pointInRect(l.x, l.y, s, 6)) {
        errors.push(`lanterns[${i}] overlaps solid`);
      }
    }
    for (const sp of spikes) {
      if (isFiniteNum(sp.x) && pointInRect(l.x, l.y, sp, 4)) {
        errors.push(`lanterns[${i}] overlaps spike`);
      }
    }
  });

  checkpoints.forEach((cp, i) => {
    trackId(`checkpoints[${i}]`, cp?.id);
    if (checkRect('checkpoints', i, cp)) {
      for (const s of solids) {
        if (isFiniteNum(s.x) && rectsOverlap(cp, s)) {
          errors.push(`checkpoints[${i}] overlaps solid`);
        }
      }
      for (const sp of spikes) {
        if (isFiniteNum(sp.x) && rectsOverlap(cp, sp)) {
          errors.push(`checkpoints[${i}] overlaps spike`);
        }
      }
    }
  });

  return { valid: errors.length === 0, errors };
}
