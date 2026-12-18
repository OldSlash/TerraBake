# Design

This change extends the optional tile companion and its Rust, C, C# and example JavaScript consumers.

The source schema has nested speed intervals, conditions and turn sequences. Preserve these as JSON objects with source segment IDs and arrays of original rules, keeping final segment order. Building labels follow final building rows. Status rows include place IDs and source attribution so clients can request them without loading or baking Places. Match the existing sorted source IDs and ownership rule. Append field bits so prior selections retain their meaning. A client opening new companions needs a matching reader. Keep outer formats and base rows unchanged. Routing and deriving missing observations are outside scope.
