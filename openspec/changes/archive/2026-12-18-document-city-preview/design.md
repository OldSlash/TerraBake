# Design

The operator guide and reader notes describe the shipped APIs.

The CLI exposes a verification depth and a separate attribution switch. The reader exposes a separate pinned identity policy and a byte verifier. Keeping one decision table avoids suggesting that these controls are interchangeable. The reader consumes one city file at a time, so the example names the decompressed input explicitly.
