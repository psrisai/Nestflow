import test from 'node:test';
import assert from 'node:assert/strict';
import {
  floorPlanTo3DScene,
  pushHistory,
  redoHistory,
  seatingTablesTo3DObjects,
  undoHistory,
  visionAnalysisTo3DScene,
} from './spatial';
import type { FloorPlanResult, RoomSpec, SeatingTable, VisionAnalysisResult } from '../types';

test('visionAnalysisTo3DScene clamps bounds, sanitizes colors, and flags estimated geometry', () => {
  const analysis: VisionAnalysisResult = {
    summary: 'Modern living room',
    spaceType: 'Living Room',
    architecturalStyle: 'Minimalist',
    estimatedRoomDimensions: { widthMeters: 50, depthMeters: 1, heightMeters: 3.2, confidence: 'Medium' },
    dominantColors: [{ name: 'Bad', hex: 'not-a-hex' }],
    materialsDetected: ['Italian Marble'],
    lightingAssessment: 'Daylight',
    detectedObjects: [
      {
        name: 'Sectional',
        modelType: 'sectional_sofa',
        category: 'Living',
        estimatedX: 99,
        estimatedZ: -99,
        widthMeters: 2.8,
        depthMeters: 1.6,
        heightMeters: 0.85,
        colorHex: '#E5E0D5',
        material: 'linen',
      },
    ],
    designOpportunities: ['Add brass pendant'],
    measurementDisclaimer: 'Estimated',
  };

  const result = visionAnalysisTo3DScene(analysis);
  assert.equal(result.rooms.length, 1);
  assert.equal(result.rooms[0].width, 22); // clamped max
  assert.equal(result.rooms[0].depth, 3); // clamped min
  assert.equal(result.rooms[0].wallColor, '#EFECE6'); // fallback hex
  assert.equal(result.rooms[0].isEstimated, true);
  assert.equal(result.objects.length, 1);
  assert.equal(result.objects[0].isEstimated, true);
  assert.ok(result.objects[0].position[0] <= 11);
});

test('floorPlanTo3DScene generates multi-room editable 3D rooms and suggested furniture', () => {
  const plan: FloorPlanResult = {
    summary: '3BHK Residence',
    totalEstimatedAreaSqFt: 2400,
    circulationNotes: ['Central foyer'],
    rooms: [
      {
        id: 'fp-1',
        name: 'Living',
        category: 'Living',
        widthMeters: 6,
        depthMeters: 5,
        offsetX: 0,
        offsetZ: 0,
        doors: 1,
        windows: 1,
        suggestedFurniture: ['sectional_sofa', 'coffee_table'],
      },
      {
        id: 'fp-2',
        name: 'Master Suite',
        category: 'Bedroom',
        widthMeters: 4.5,
        depthMeters: 4,
        offsetX: 5.5,
        offsetZ: 0,
        doors: 1,
        windows: 1,
        suggestedFurniture: ['king_bed'],
      },
    ],
    measurementDisclaimer: 'Estimated',
  };

  const scene = floorPlanTo3DScene(plan);
  assert.equal(scene.rooms.length, 2);
  assert.equal(scene.objects.length, 3);
  assert.equal(scene.rooms[1].floorMaterial, 'teak');
});

test('seatingTablesTo3DObjects syncs seating tables into target room without duplicating', () => {
  const room: RoomSpec = {
    id: 'r1',
    name: 'Hall',
    category: 'Hall',
    width: 10,
    depth: 8,
    height: 3.5,
    offsetX: 0,
    offsetZ: 0,
    wallColor: '#F2EFE9',
    floorMaterial: 'marble',
    floorColor: '#E8E2D7',
    openings: [],
  };
  const tables: SeatingTable[] = [
    { id: 't1', name: 'VIP 1', shape: 'round', capacity: 8, x: 25, y: 50, zone: 'Hall' },
    { id: 't2', name: 'Head Table', shape: 'rectangular', capacity: 10, x: 75, y: 50, zone: 'Hall' },
  ];

  const first = seatingTablesTo3DObjects(tables, room, []);
  assert.equal(first.length, 2);
  assert.equal(first[0].modelType, 'banquet_table');
  assert.equal(first[1].modelType, 'dining_table');

  const second = seatingTablesTo3DObjects(tables, room, first);
  assert.equal(second.length, 2); // replaces previous synced seating cleanly
});

test('history stack supports push, undo, and redo deterministically', () => {
  let stack = { past: [] as number[], present: 1, future: [] as number[] };
  stack = pushHistory(stack, 2);
  stack = pushHistory(stack, 3);
  assert.equal(stack.present, 3);
  stack = undoHistory(stack);
  assert.equal(stack.present, 2);
  stack = redoHistory(stack);
  assert.equal(stack.present, 3);
});
