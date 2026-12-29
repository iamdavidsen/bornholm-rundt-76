export interface ReplayAudio {
  readonly track: MediaStreamTrack
  stop(): void
}

/** Connect the final game mix in parallel with the speakers. Nothing is
 * connected to an input device or looped back to the audio context. */
export function tap(ctx: AudioContext, output: GainNode, release: () => void): ReplayAudio | undefined {
  if (ctx.state !== 'running' || !ctx.createMediaStreamDestination) return
  let sink: MediaStreamAudioDestinationNode | undefined
  let connected = false
  function stop() {
    if (!sink) return
    const node = sink
    sink = undefined
    try {
      if (connected) output.disconnect(node)
    } finally {
      for (const track of node.stream.getTracks()) {
        track.removeEventListener('ended', stop)
        track.stop()
      }
      release()
    }
  }
  try {
    sink = ctx.createMediaStreamDestination()
    const [track] = sink.stream.getAudioTracks()
    if (!track || track.readyState !== 'live') { stop(); return }
    output.connect(sink)
    connected = true
    track.addEventListener('ended', stop, {once:true})
    return { track, stop }
  } catch {
    stop()
    return
  }
}
