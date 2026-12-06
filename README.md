# Rubik's Cube Solution using WebGPU

For N = 2 to N = 5.

## Try It !

Static site. No server, environment variables, Docker, database, or cloud GPU required.
Link : https://nxnxn-rubik-cube-visualizer-and-solver.onrender.com/

## Architecture

Browser-based solver for 2×2, 3×3, 4×4 and 5×5 cubes, using JavaScript, Three.js and optional WebGPU. It solves the current cube state without relying on scramble history or guaranteeing minimum moves.

```text
Cube UI → Sticker state → Lookup tables (GPU/CPU)
    → NxN reduction (4×4/5×5 only)
    → Layer-by-layer solver → Validation → Animation
```

## State representation

- `Uint8Array` stores `6N²` visible sticker colors.
- Integer coordinates and cached move permutations replace floating-point calculations during solving.
- Odd-sized cubes use reference centers to normalize orientation.

## Solving algorithms

### 2×2 and 3×3: Layer-by-layer

1. **Top face:** Solve the cross (3×3) and orient top corners.
2. **Side T:** Align top-layer pieces with the side colors.
3. **Middle edges:** Insert edges using predefined left/right insertion macros (skip for 2×2).
4. **Bottom layer:** Solve remaining orientations and permutations using a lookup table.

Reverse breadth-first search (BFS) precomputes exact abstract distances. The solver follows decreasing distances using moves or macros that restore previously solved regions. This is not a globally optimal search.

### 4×4 and 5×5: Reduction

1. Normalize wing permutation parity when necessary.
2. Solve center blocks independently by orbit (one orbit for 4×4, two for 5×5).
3. Pair wing edges to match a legal virtual 3×3.
4. Apply the four-stage layer-by-layer solver.

Center and wing repair uses isolated three-piece commutators, `[A,B] = A B A⁻¹ B⁻¹`, with precomputed setup paths. Each orbit lookup covers 12,144 ordered triples.

## GPU acceleration

WebGPU/WGSL parallelizes reverse BFS for selected lookup tables. Atomic updates prevent duplicate discoveries. The CPU selects macros, handles parity, builds last-layer tables and verifies the final solution.

Tables are cached for the page session. CPU fallback is automatic if WebGPU is unavailable or fails. GPU acceleration targets table generation, not the entire solve.

## Deployment

Render Static Site serves the HTML, CSS and JavaScript over HTTPS. Computation runs on the visitor's CPU/GPU; no backend or rented GPU is required.

- Build command: `echo "No build required"`
- Publish directory: `public`

## Testing and limitations

- 600/600 CPU scramble tests and 600/600 CPU-generated GPU-format integration tests passed.
- Solutions are non-optimal; larger cubes require many moves.

## Local test

From the repository root, run `python -m http.server 8000 --directory public`
and open http://localhost:8000/. The site requires access to jsDelivr for the
pinned Three.js r159 script.

Optional Node.js solver regression tests (no npm dependencies):
```
node tests/test_solver.js
node tests/test_solver.js --reference-tables
```
The second command tests GPU-table integration with CPU reference tables,
not actual GPU execution.
