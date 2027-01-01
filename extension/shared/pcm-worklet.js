/*
 * Copyright 2027 Gideon Wang (gideonwj)
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
/**
 * AudioWorklet 采集处理器（在音频渲染线程运行，取代已废弃的 ScriptProcessorNode）。
 * 单声道收集 Float32 采样，攒满 chunkFrames 后通过 port 把整块样本回传主线程；
 * 不向 outputs 写任何数据（输出保持静音，因此不需要 gain=0 驱动节点）。
 */
class DsvPcmCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    let chunkFrames = Number(opts.chunkFrames);
    if (!Number.isFinite(chunkFrames) || chunkFrames < 128) chunkFrames = 1024;
    this.chunkFrames = Math.floor(chunkFrames);
    this.buf = [];
    this.stopped = false;
    this.port.onmessage = (e) => {
      if (e.data && e.data.type === 'stop') this.stopped = true;
    };
  }

  process(inputs) {
    if (this.stopped) return false;
    const input = inputs[0];
    if (!input || !input.length) return true;
    const ch = input[0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) this.buf.push(ch[i]);
    while (this.buf.length >= this.chunkFrames) {
      const slice = this.buf.splice(0, this.chunkFrames);
      const out = new Float32Array(slice);
      this.port.postMessage(
        { type: 'chunk', samples: out.buffer, sampleRate: sampleRate },
        [out.buffer]
      );
    }
    return true;
  }
}

registerProcessor('dsv-pcm-capture', DsvPcmCaptureProcessor);
