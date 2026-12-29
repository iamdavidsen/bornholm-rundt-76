import type {Mesh} from 'three/webgpu'

/** Final eviction only. A shared material outlives thousands of tiles.
 * Freeing its geometry releases the GPU buffers, but Three keeps a render
 * record and its listeners until the mesh itself emits 'dispose'. Retire
 * the mesh (and any mirror of it) before releasing its owned buffer. */
export function retire(mesh:Mesh){
  mesh.dispose()
  mesh.geometry.dispose()
}
