import * as THREE from 'three';
import type { SceneObject3D, SurfaceMaterialType } from '../types';

function getPbrProps(material: SurfaceMaterialType): { roughness: number; metalness: number } {
  switch (material) {
    case 'brass':
      return { roughness: 0.22, metalness: 0.88 };
    case 'marble':
      return { roughness: 0.24, metalness: 0.05 };
    case 'glass':
      return { roughness: 0.08, metalness: 0.1 };
    case 'teak':
    case 'walnut':
      return { roughness: 0.52, metalness: 0.04 };
    case 'velvet':
      return { roughness: 0.88, metalness: 0.0 };
    case 'plaster':
      return { roughness: 0.82, metalness: 0.02 };
    case 'linen':
    default:
      return { roughness: 0.85, metalness: 0.0 };
  }
}

function makeMat(
  color: string | number,
  roughness: number,
  metalness = 0.04,
  extra?: Partial<THREE.MeshStandardMaterialParameters>
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    ...extra,
  });
}

function addBox(
  group: THREE.Group,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  castShadow = true
) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function addCyl(
  group: THREE.Group,
  rt: number,
  rb: number,
  h: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  radialSegments = 18
) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, radialSegments), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

/**
 * Builds composite 3–12+ part procedural 3D architectural furniture/decor groups
 * grounded cleanly at bottom-center (y = 0) with varied PBR roughness/metalness.
 */
export function buildProceduralFurnitureGroup(
  item: SceneObject3D,
  contactShadowTexture: THREE.CanvasTexture
): THREE.Group {
  const group = new THREE.Group();
  group.userData = { objectId: item.id, isSelectable: true };

  const pbr = getPbrProps(item.material);
  const primaryMat = makeMat(item.color, pbr.roughness, pbr.metalness);
  const accentMat = makeMat(item.accentColor || '#B47B38', 0.45, 0.25);
  const brassMat = makeMat('#C49347', 0.24, 0.86);
  const walnutMat = makeMat('#5D3E29', 0.52, 0.04);
  const darkMat = makeMat('#1D2026', 0.35, 0.15);
  const foliageMat = makeMat(item.color || '#486B49', 0.72, 0.02);
  const warmGlowMat = makeMat('#FFF1CF', 0.25, 0.05, {
    emissive: new THREE.Color('#FFD98A'),
    emissiveIntensity: 0.75,
  });

  // Soft contact grounding shadow disc for floor-standing objects
  if (item.modelType !== 'chandelier' && item.modelType !== 'rug') {
    const shadowGeo = new THREE.PlaneGeometry(
      item.dimensions.width * 1.15,
      item.dimensions.depth * 1.15
    );
    const shadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });
    const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.015;
    shadowDisc.userData = { ignoreRaycast: true };
    group.add(shadowDisc);
  }

  switch (item.modelType) {
    case 'sectional_sofa': {
      // Base walnut plinth & legs
      addBox(group, 2.7, 0.12, 0.95, 0, 0.14, -0.35, walnutMat);
      addBox(group, 1.0, 0.12, 1.65, 0.85, 0.14, 0.0, walnutMat);
      [
        [-1.25, -0.72],
        [1.25, -0.72],
        [1.25, 0.72],
        [0.45, 0.72],
        [-1.25, 0.05],
      ].forEach(([lx, lz]) => addCyl(group, 0.028, 0.022, 0.1, lx, 0.05, lz, walnutMat, 10));

      // Main cushions & chaise cushion
      addBox(group, 0.86, 0.2, 0.88, -0.88, 0.3, -0.34, primaryMat);
      addBox(group, 0.86, 0.2, 0.88, 0.0, 0.3, -0.34, primaryMat);
      addBox(group, 0.92, 0.2, 1.56, 0.88, 0.3, 0.0, primaryMat);

      // Backrest & armrests
      addBox(group, 2.74, 0.58, 0.22, 0, 0.52, -0.74, primaryMat);
      addBox(group, 0.22, 0.44, 0.94, -1.28, 0.44, -0.34, primaryMat);
      addBox(group, 0.22, 0.44, 0.94, 1.28, 0.44, -0.34, primaryMat);

      // Throw pillows (contrasting texture)
      const p1 = addBox(group, 0.38, 0.36, 0.14, -0.95, 0.56, -0.54, accentMat);
      p1.rotation.y = 0.28;
      const p2 = addBox(group, 0.38, 0.36, 0.14, 0.9, 0.56, -0.54, accentMat);
      p2.rotation.y = -0.25;
      addBox(group, 0.34, 0.32, 0.12, -0.05, 0.54, -0.56, brassMat);
      break;
    }

    case 'armchair': {
      addBox(group, 0.76, 0.14, 0.74, 0, 0.32, 0, primaryMat);
      addBox(group, 0.72, 0.48, 0.16, 0, 0.62, -0.3, primaryMat);
      addBox(group, 0.12, 0.32, 0.68, -0.36, 0.46, -0.02, accentMat);
      addBox(group, 0.12, 0.32, 0.68, 0.36, 0.46, -0.02, accentMat);
      [
        [-0.32, -0.3],
        [0.32, -0.3],
        [-0.32, 0.3],
        [0.32, 0.3],
      ].forEach(([lx, lz]) => addCyl(group, 0.024, 0.018, 0.28, lx, 0.14, lz, walnutMat, 10));
      break;
    }

    case 'coffee_table': {
      // Honed marble tabletop
      addBox(group, 1.32, 0.06, 0.82, 0, 0.39, 0, primaryMat);
      // Architectural brushed brass X-base
      addBox(group, 0.92, 0.34, 0.04, 0, 0.19, 0, brassMat);
      addBox(group, 0.04, 0.34, 0.54, 0, 0.19, 0, brassMat);
      // Tabletop ceramic bowl & architectural coffee book
      addCyl(group, 0.14, 0.1, 0.09, -0.22, 0.46, 0.05, accentMat, 16);
      addBox(group, 0.28, 0.04, 0.22, 0.24, 0.44, -0.05, darkMat);
      break;
    }

    case 'dining_table': {
      // Honed marble slab + dual sculptural pedestals
      addBox(group, 2.15, 0.07, 1.05, 0, 0.74, 0, primaryMat);
      addBox(group, 0.18, 0.7, 0.65, -0.68, 0.35, 0, primaryMat);
      addBox(group, 0.18, 0.7, 0.65, 0.68, 0.35, 0, primaryMat);
      addCyl(group, 0.18, 0.12, 0.08, 0, 0.81, 0, brassMat, 16);

      // 6 sculpted walnut & linen dining chairs
      const chairXs = [-0.66, 0, 0.66];
      chairXs.forEach((cx) => {
        [-0.64, 0.64].forEach((cz) => {
          const dir = cz > 0 ? 1 : -1;
          addBox(group, 0.44, 0.06, 0.44, cx, 0.45, cz, accentMat);
          addBox(group, 0.42, 0.38, 0.06, cx, 0.66, cz + dir * 0.2, accentMat);
          addCyl(group, 0.018, 0.014, 0.44, cx - 0.18, 0.22, cz - 0.17, walnutMat, 8);
          addCyl(group, 0.018, 0.014, 0.44, cx + 0.18, 0.22, cz - 0.17, walnutMat, 8);
          addCyl(group, 0.018, 0.014, 0.44, cx - 0.18, 0.22, cz + 0.17, walnutMat, 8);
          addCyl(group, 0.018, 0.014, 0.44, cx + 0.18, 0.22, cz + 0.17, walnutMat, 8);
        });
      });
      break;
    }

    case 'king_bed': {
      // Platform frame + tall upholstered headboard
      addBox(group, 2.05, 0.24, 2.15, 0, 0.18, 0.04, walnutMat);
      addBox(group, 2.2, 1.18, 0.14, 0, 0.6, -1.04, accentMat);
      // Mattress + duvet throw
      addBox(group, 1.94, 0.24, 2.02, 0, 0.42, 0.02, primaryMat);
      addBox(group, 1.98, 0.1, 0.85, 0, 0.51, 0.6, accentMat);
      // 4 layered pillows
      addBox(group, 0.68, 0.16, 0.38, -0.45, 0.6, -0.72, primaryMat);
      addBox(group, 0.68, 0.16, 0.38, 0.45, 0.6, -0.72, primaryMat);
      addBox(group, 0.42, 0.15, 0.22, -0.35, 0.62, -0.46, accentMat);
      addBox(group, 0.42, 0.15, 0.22, 0.35, 0.62, -0.46, accentMat);
      // Twin floating walnut nightstands & warm brass lamps
      [-1.36, 1.36].forEach((nx) => {
        addBox(group, 0.46, 0.22, 0.42, nx, 0.42, -0.82, walnutMat);
        addCyl(group, 0.05, 0.06, 0.18, nx, 0.62, -0.82, brassMat, 12);
        addCyl(group, 0.1, 0.12, 0.16, nx, 0.76, -0.82, warmGlowMat, 14);
      });
      break;
    }

    case 'kitchen_island': {
      // Fluted cabinet body + stone waterfall counter
      addBox(group, 2.42, 0.86, 0.88, 0, 0.43, 0, accentMat);
      addBox(group, 2.6, 0.07, 1.02, 0, 0.89, 0, primaryMat);
      // Inset sink & brass gooseneck faucet
      addBox(group, 0.56, 0.03, 0.42, -0.55, 0.92, 0, darkMat);
      addCyl(group, 0.018, 0.018, 0.26, -0.55, 1.05, -0.22, brassMat, 10);
      addBox(group, 0.03, 0.03, 0.16, -0.55, 1.18, -0.15, brassMat);
      // 3 architectural barstools
      [-0.75, 0, 0.75].forEach((sx) => {
        addCyl(group, 0.17, 0.17, 0.06, sx, 0.64, 0.66, walnutMat, 14);
        addCyl(group, 0.02, 0.024, 0.62, sx, 0.31, 0.66, darkMat, 10);
        addCyl(group, 0.14, 0.14, 0.02, sx, 0.02, 0.66, brassMat, 12);
      });
      break;
    }

    case 'wardrobe': {
      addBox(group, 2.0, 2.32, 0.62, 0, 1.18, 0, primaryMat);
      // Door seams & vertical brushed brass pulls
      addBox(group, 0.02, 2.26, 0.02, 0, 1.18, 0.315, darkMat);
      addBox(group, 0.02, 2.26, 0.02, -0.5, 1.18, 0.315, darkMat);
      addBox(group, 0.02, 2.26, 0.02, 0.5, 1.18, 0.315, darkMat);
      [-0.08, 0.08, -0.58, 0.58].forEach((hx) =>
        addBox(group, 0.02, 0.42, 0.03, hx, 1.15, 0.33, brassMat)
      );
      break;
    }

    case 'tv_console': {
      // Slatted architectural feature backdrop + floating credenza + screen
      addBox(group, 2.5, 2.4, 0.06, 0, 1.25, -0.2, primaryMat);
      for (let i = -5; i <= 5; i++) {
        addBox(group, 0.05, 2.38, 0.05, i * 0.22, 1.25, -0.16, walnutMat, false);
      }
      addBox(group, 2.25, 0.36, 0.44, 0, 0.36, 0.05, primaryMat);
      addBox(group, 1.52, 0.88, 0.05, 0, 1.32, -0.1, darkMat);
      addCyl(group, 0.08, 0.06, 0.22, -0.82, 0.65, 0.06, brassMat, 14);
      break;
    }

    case 'vanity': {
      addBox(group, 1.4, 0.5, 0.54, 0, 0.58, 0, walnutMat);
      addBox(group, 1.44, 0.06, 0.56, 0, 0.85, 0, primaryMat);
      addCyl(group, 0.2, 0.16, 0.12, -0.34, 0.94, 0.02, primaryMat, 16);
      addCyl(group, 0.2, 0.16, 0.12, 0.34, 0.94, 0.02, primaryMat, 16);
      // Backlit brass framed mirror
      addBox(group, 1.26, 0.92, 0.04, 0, 1.58, -0.24, brassMat);
      addBox(group, 1.2, 0.86, 0.05, 0, 1.58, -0.23, makeMat('#CFE0EA', 0.08, 0.72));
      break;
    }

    case 'planter': {
      // Ribbed ceramic pot + soil + multi-stem sculptural foliage canopy
      addCyl(group, 0.24, 0.18, 0.44, 0, 0.22, 0, accentMat, 16);
      addCyl(group, 0.22, 0.22, 0.03, 0, 0.43, 0, walnutMat, 14);
      addCyl(group, 0.03, 0.04, 0.78, 0, 0.82, 0, walnutMat, 8);
      const canopyOffsets: Array<[number, number, number, number]> = [
        [0, 1.28, 0, 0.34],
        [0.2, 1.12, 0.12, 0.24],
        [-0.22, 1.15, -0.1, 0.26],
        [0.08, 1.45, -0.12, 0.22],
        [-0.12, 1.0, 0.2, 0.2],
      ];
      canopyOffsets.forEach(([cx, cy, cz, r]) => {
        const leaf = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), foliageMat);
        leaf.position.set(cx, cy, cz);
        leaf.castShadow = true;
        group.add(leaf);
      });
      break;
    }

    case 'rug': {
      // Offset cleanly above floor (y = 0.025) to prevent Z-fighting
      addBox(group, item.dimensions.width, 0.022, item.dimensions.depth, 0, 0.025, 0, primaryMat, false);
      addBox(
        group,
        item.dimensions.width - 0.22,
        0.024,
        item.dimensions.depth - 0.22,
        0,
        0.026,
        0,
        accentMat,
        false
      );
      break;
    }

    case 'chandelier': {
      addCyl(group, 0.12, 0.12, 0.06, 0, 0.68, 0, brassMat, 16);
      addCyl(group, 0.02, 0.02, 0.48, 0, 0.44, 0, brassMat, 10);
      addCyl(group, 0.46, 0.46, 0.03, 0, 0.22, 0, brassMat, 24);
      for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * Math.PI * 2;
        const gx = Math.cos(angle) * 0.44;
        const gz = Math.sin(angle) * 0.44;
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 14), warmGlowMat);
        bulb.position.set(gx, 0.18, gz);
        group.add(bulb);
      }
      break;
    }

    case 'floor_lamp': {
      addCyl(group, 0.18, 0.2, 0.05, 0, 0.025, 0, makeMat('#EAE5DC', 0.25, 0.05), 16);
      addCyl(group, 0.018, 0.022, 1.48, 0, 0.76, 0, brassMat, 10);
      addCyl(group, 0.16, 0.22, 0.34, 0, 1.56, 0, warmGlowMat, 18);
      break;
    }

    case 'wedding_stage': {
      // Elevated dais + carpet + 4 carved ivory/brass mandap pillars + canopy + couple sofa
      addBox(group, 4.8, 0.32, 2.8, 0, 0.16, 0, primaryMat);
      addBox(group, 4.5, 0.04, 2.5, 0, 0.34, 0, accentMat);
      [
        [-2.1, -1.15],
        [2.1, -1.15],
        [-2.1, 1.15],
        [2.1, 1.15],
      ].forEach(([px, pz]) => {
        addCyl(group, 0.09, 0.12, 2.45, px, 1.54, pz, brassMat, 14);
        addBox(group, 0.32, 0.14, 0.32, px, 0.4, pz, primaryMat);
      });
      // Draped canopy header + floral marigold frieze
      addBox(group, 4.5, 0.22, 2.55, 0, 2.78, 0, primaryMat);
      addBox(group, 4.3, 0.18, 0.16, 0, 2.6, 1.18, makeMat('#E39A2B', 0.78, 0.02));
      // Couple loveseat
      addBox(group, 1.75, 0.42, 0.72, 0, 0.56, -0.35, primaryMat);
      addBox(group, 1.75, 0.62, 0.16, 0, 0.92, -0.66, accentMat);
      // Twin brass urlis
      [-1.55, 1.55].forEach((ux) => addCyl(group, 0.24, 0.16, 0.22, ux, 0.45, 0.72, brassMat, 16));
      break;
    }

    case 'banquet_table': {
      addCyl(group, 0.82, 0.88, 0.75, 0, 0.375, 0, primaryMat, 24);
      addCyl(group, 0.84, 0.84, 0.04, 0, 0.76, 0, primaryMat, 24);
      // Floral centerpiece & brass stand
      addCyl(group, 0.06, 0.12, 0.24, 0, 0.88, 0, brassMat, 12);
      const floral = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 1), makeMat('#E5A63E', 0.75, 0.04));
      floral.position.set(0, 1.08, 0);
      group.add(floral);
      // 6 radial banquet chairs
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const cx = Math.cos(a) * 1.08;
        const cz = Math.sin(a) * 1.08;
        const chairGroup = new THREE.Group();
        chairGroup.position.set(cx, 0, cz);
        chairGroup.rotation.y = -a + Math.PI / 2;
        addBox(chairGroup, 0.4, 0.06, 0.4, 0, 0.44, 0, primaryMat);
        addBox(chairGroup, 0.38, 0.42, 0.05, 0, 0.67, 0.18, brassMat);
        addCyl(chairGroup, 0.016, 0.014, 0.44, -0.16, 0.22, -0.16, brassMat, 8);
        addCyl(chairGroup, 0.016, 0.014, 0.44, 0.16, 0.22, -0.16, brassMat, 8);
        addCyl(chairGroup, 0.016, 0.014, 0.44, -0.16, 0.22, 0.16, brassMat, 8);
        addCyl(chairGroup, 0.016, 0.014, 0.44, 0.16, 0.22, 0.16, brassMat, 8);
        group.add(chairGroup);
      }
      break;
    }

    case 'floral_arch': {
      [-1.15, 1.15].forEach((ax) => {
        addBox(group, 0.34, 0.45, 0.34, ax, 0.225, 0, accentMat);
        addCyl(group, 0.08, 0.09, 2.0, ax, 1.4, 0, brassMat, 12);
      });
      const archGeo = new THREE.TorusGeometry(1.15, 0.16, 10, 24, Math.PI);
      const archMesh = new THREE.Mesh(archGeo, primaryMat);
      archMesh.position.set(0, 1.55, 0);
      archMesh.castShadow = true;
      group.add(archMesh);
      break;
    }

    case 'balcony_lounge': {
      addBox(group, 1.9, 0.12, 0.78, 0, 0.28, 0, primaryMat);
      addBox(group, 1.76, 0.16, 0.7, 0, 0.42, 0.02, accentMat);
      addBox(group, 1.84, 0.42, 0.12, 0, 0.62, -0.34, primaryMat);
      [
        [-0.86, -0.32],
        [0.86, -0.32],
        [-0.86, 0.32],
        [0.86, 0.32],
      ].forEach(([lx, lz]) => addCyl(group, 0.03, 0.025, 0.28, lx, 0.14, lz, primaryMat, 10));
      break;
    }
  }

  return group;
}
