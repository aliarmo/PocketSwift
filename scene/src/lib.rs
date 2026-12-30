//! Worker-local scene reconciler. Both ABIs use little-endian u32 words.
//! A frame is preorder [kind, parent index, key lo/hi, action, byte length, UTF-8…].
//! Index zero is the device. Keys describe Swift structural/ForEach identity.
use std::cell::RefCell;
use std::collections::HashMap;
mod arithmetic;
mod audio;
mod barcode;
mod markup;
mod clip;

// Raw values of the Swift Kind enum relevant to layout and input.
mod kind {
    pub const TEXT: u32 = 1;
    pub const TOGGLE: u32 = 3;
    pub const COLUMN: u32 = 4;
    pub const ROW: u32 = 5;
    pub const STACK: u32 = 6;
    pub const SCROLL: u32 = 7;
    pub const SPACE: u32 = 8;
    pub const DIVIDER: u32 = 9;
    pub const PADDING: u32 = 10;
    pub const BACKGROUND: u32 = 11;
    pub const COLOR: u32 = 12;
    pub const RADIUS: u32 = 13;
    pub const WIDE: u32 = 14;
    pub const FRAME: u32 = 15;
    pub const OPACITY: u32 = 16;
    pub const FONT: u32 = 17;
    pub const DISABLED_GROUP: u32 = 18;
    pub const SIZE: u32 = 19;
    pub const WEIGHT: u32 = 20;
    pub const FIELD: u32 = 21;
    pub const EDITOR: u32 = 22;
    pub const SLIDER: u32 = 23;
    pub const PROGRESS: u32 = 24;
    pub const SECURE: u32 = 25;
    pub const PICKER: u32 = 26;
    pub const PAGE: u32 = 27;
    pub const LIST: u32 = 28;
    pub const SHEET: u32 = 29;
    pub const GEOMETRY: u32 = 30;
    pub const CANVAS: u32 = 31;
    pub const SHAPE: u32 = 32;
    pub const IMAGE: u32 = 33;
    pub const FLEXIBLE: u32 = 34;
    pub const NAVIGATION: u32 = 35;
    pub const OFFSET: u32 = 37;
    pub const ACCESSIBILITY: u32 = 42;
    pub const LINE_LIMIT: u32 = 45;
    pub const SAFE_AREA: u32 = 48;
    pub const SHADOW: u32 = 50;
    pub const UIHOST: u32 = 51;
    pub const SCENE3D: u32 = 53;
    pub const PHOTO: u32 = 56;
    pub const TINT: u32 = 58;
    pub const TEXT_ALIGN: u32 = 60;
    pub const GRID: u32 = 61;
    pub const TABS: u32 = 63;
    pub const TABPAGE: u32 = 64;
    pub const TABBAR: u32 = 65;
    pub const ASSET: u32 = 67;
    pub const MOTION: u32 = 69;
    pub const SEGMENTS: u32 = 71;
    pub const DECORATION: u32 = 75;
    pub const CLIP_SHAPE: u32 = 76;
    pub const TOOLBAR: u32 = 78;
    pub const FORMATTED_FIELD: u32 = 81;
    pub const INLINE_PICKER: u32 = 83;
    pub const SECTION: u32 = 84;
    pub const SECTION_HEADER: u32 = 85;
    pub const SECTION_FOOTER: u32 = 86;
    pub const TEXT_STYLE: u32 = 87;
    pub const FITTING: u32 = 88;
    pub const CANDIDATE: u32 = 89;
    pub const EFFECT: u32 = 90;
    pub const WHEEL: u32 = 91;
    pub const MAP: u32 = 94;
    pub const PAGER: u32 = 95;
    pub const CHART: u32 = 97;
    pub const SWIPE_ROW: u32 = 98;
    pub const PROBE: u32 = 100;
    pub const LAST: u32 = 100;
}
use kind::*;
const X: u32 = 1;
const Y: u32 = 2;
const ROW_CHILD: u32 = 4;
const DISABLED: u32 = 8;
const HAS_CHILD: u32 = 16;
const Z_CHILD: u32 = 32;
const INSTANCED: u32 = 64;
const SQUARE_FRAME: u32 = 128;
// On a flexible frame this bit marks a resizable image with finite bounds.
const BOUNDED_IMAGE: u32 = 128;
// A scrolling descendant accepts the remaining viewport height. Its entire
// document must not become the minimum height of surrounding stacks.
const SCROLL_VIEWPORT: u32 = 256;
// minimumScaleFactor participates in width negotiation before the browser
// measures the text. A chain of intrinsic wrappers would otherwise make a
// horizontal row as wide as its original, unscaled title.
const SHRINK_LABEL: u32 = 512;
// A narrow vertical scroller (for example a column of row headers)
// can keep its intrinsic width beside a second, wider scroll viewport.
const INTRINSIC_SCROLL: u32 = 1024;
// An invisible panel and its transparent layout wrappers must not
// intercept hits intended for a sibling behind them.
const TRANSPARENT: u32 = 2048;
// Internal to the two layout passes. Propagate a horizontal proposal
// through text styling without shrinking unrelated controls or icons.
const ROW_TEXT_PROPOSAL: u32 = 4096;
// After the row pass a bounded frame uses this bit to accept a grid or
// aspect ratio proposal without treating the maximum as its ideal size.
const PROPOSED_FRAME: u32 = 4096;
// Bottom-up transient marker, consumed by the first image frame.
const RESIZABLE_IMAGE: u32 = 8192;
// A flexible row of controls starts at its ideal width when competing
// with a Spacer. Equal-width buttons inside it still start at zero.
const IDEAL_ROW: u32 = 16384;
const HAS_SPACE: u32 = 32768;
// Once a row has consumed HAS_SPACE, this bit tells the renderer to give
// surplus space to a GeometryReader before ordinary spacers grow.
const READER_FIRST: u32 = 32768;
// The high half of the flag word carries a bounded ScrollView proposal
// in quarter points. A background or tint does not absorb the limit.
const VIEWPORT_HEIGHT: u32 = 0xffff_0000;
const SET: u32 = 1;
// Direction shares the kind word on the wire, but never changes identity.
// Swift describes each node. The DOM needs only inheritance boundaries.
const RTL: u32 = 1 << 31;
const LTR: u32 = 1 << 30;
const PLACE: u32 = 2;
const REMOVE: u32 = 3;
const MAX_WORDS: usize = 4 * 1024 * 1024;
const MAX_NODES: usize = 100_000;

#[derive(Clone, Default)]
struct Node {
    kind: u32,
    parent: usize,
    key: u64,
    action: u32,
    start: usize,
    bytes: usize,
    id: u32,
    flags: u32,
    last: usize,
    prev: usize,
    old_position: usize,
    place: bool,
    depth: u16,
    claimed: bool,
    sized_cell: bool,
    scroll_width: bool,
    reader_axes: u8,
    rtl: bool,
    direction: u8,
    last_retained: usize,
}
impl Node {
    fn words(&self) -> usize {
        self.bytes.div_ceil(4)
    }
    fn data<'a>(&self, buf: &'a [u32]) -> &'a [u32] {
        &buf[self.start..self.start + self.words()]
    }
    fn ends_with(&self, buf: &[u32], suffix: &[u8]) -> bool {
        self.bytes >= suffix.len() && suffix.iter().enumerate().all(|(i, &byte)| {
            let index = self.bytes - suffix.len() + i;
            buf[self.start + index / 4].to_le_bytes()[index % 4] == byte
        })
    }
    // Only an unbounded maximum passes the entire proposal to its parent.
    // Read the signs directly from the packed ASCII fields on the hot path.
    fn finite_axes(&self, buf:&[u32]) -> u32 {
        let data = self.data(buf);
        let mut fields = data.iter().flat_map(|word| word.to_le_bytes()).take(self.bytes.min(64));
        let mut axes = if fields.next().is_some_and(|c|c.is_ascii_digit()) { X } else { 0 };
        if self.kind == FLEXIBLE && fields.any(|c|c == b' ')
            && fields.next().is_some_and(|c|c.is_ascii_digit()) { axes |= Y; }
        axes
    }
    fn height_limit(&self, buf:&[u32]) -> u32 {
        if self.bytes>64 { return 0 }
        let mut bytes=[0u8;64];
        for (field,value) in bytes.chunks_exact_mut(4).zip(self.data(buf)) {
            field.copy_from_slice(&value.to_le_bytes());
        }
        let height=std::str::from_utf8(&bytes[..self.bytes]).ok()
            .and_then(|s|s.split_ascii_whitespace().nth(1))
            .and_then(|s|s.parse::<f32>().ok()).unwrap_or(-1.);
        if (0.0..16384.0).contains(&height) {
            ((height*4.).round() as u32).clamp(1,65535)<<16
        } else { 0 }
    }
}
#[derive(Default)]
struct Scene {
    input: Vec<u32>,
    old_input: Vec<u32>,
    nodes: Vec<Node>,
    old: Vec<Node>,
    out: Vec<u32>,
    actions: HashMap<u32, u32>,
    next: u32,
}
impl Scene {
    fn decode(&mut self) -> Result<(), u32> {
        self.nodes.clear();
        self.nodes.push(Node::default());
        let mut i = 0;
        while i < self.input.len() {
            let [tag, p, lo, hi, action, len] = *self.input[i..].first_chunk::<6>().ok_or(1u32)?;
            let kind = tag & !RTL;
            let rtl = tag & RTL != 0;
            i += 6;
            let parent = p as usize;
            if parent >= self.nodes.len()
                || self.nodes.len() > MAX_NODES
                || kind == 0
                || kind > LAST
            {
                return Err(2);
            }
            let ancestor = &self.nodes[parent];
            let mut n = Node {
                kind,
                parent,
                key: (hi as u64) << 32 | lo as u64,
                action,
                start: i,
                bytes: len as usize,
                depth: ancestor.depth + 1,
                // Propagate the horizontal proposal through outer scroll
                // content modifiers. A nested stack starts its own layout.
                scroll_width: if ancestor.kind == SCROLL {
                    ancestor.data(&self.input).first().is_some_and(|v| v & 255 == b'1' as u32)
                } else {
                    ancestor.scroll_width && !matches!(ancestor.kind,
                        COLUMN | ROW | STACK | GRID | FRAME | WIDE | FLEXIBLE | SHEET | DECORATION)
                },
                sized_cell: !matches!(kind, DECORATION | SHEET)
                    && (ancestor.sized_cell || ancestor.kind == GRID
                        || ancestor.kind == EFFECT && matches!(ancestor.data(&self.input).first(), Some(&mode)
                            if mode == u32::from_le_bytes(*b"fit ") || mode == u32::from_le_bytes(*b"fill"))),
                rtl,
                direction: if rtl == ancestor.rtl { 0 } else if rtl { 2 } else { 1 },
                ..Node::default()
            };
            i += n.words();
            if i > self.input.len() || n.depth > 256 {
                return Err(3);
            }
            n.flags = ancestor.flags & DISABLED;
            if matches!(ancestor.kind, ROW | TOOLBAR)
                || (kind == DIVIDER && ancestor.kind == FRAME && ancestor.flags & ROW_CHILD != 0)
            {
                n.flags |= ROW_CHILD
            }
            if ancestor.kind == ROW || ancestor.flags & ROW_TEXT_PROPOSAL != 0 {
                match kind {
                    TEXT => n.flags |= SHRINK_LABEL,
                    // Padding, color, font, weight, size and styling modifiers.
                    COLUMN | PADDING | BACKGROUND | COLOR | RADIUS | OPACITY | FONT | SIZE | WEIGHT
                    | ACCESSIBILITY | SHADOW | TINT | TEXT_ALIGN | MOTION | TEXT_STYLE => {
                        n.flags |= ROW_TEXT_PROPOSAL;
                    }
                    // fixedSize's low bit fixes the width. A vertically fixed
                    // paragraph still wraps to the row's remaining width.
                    EFFECT if n.data(&self.input).first() != Some(&u32::from_le_bytes(*b"fixe"))
                        || n.ends_with(&self.input,b" 2") || n.ends_with(&self.input,b" 0") => {
                        n.flags |= ROW_TEXT_PROPOSAL;
                    }
                    _ => (),
                }
            }
            if ancestor.kind == STACK {
                n.flags |= Z_CHILD
            }
            if kind == DISABLED_GROUP
                && n.data(&self.input).first() == Some(&u32::from_le_bytes(*b"true"))
            {
                n.flags |= DISABLED
            }
            // 8 words per filled rect/ellipse. A variable-length path or stroke
            // forces the whole layer through 2D to preserve painter order.
            if kind == CANVAS
                && n.bytes >= 256 * 32
                && n.bytes % 32 == 0
                && n.data(&self.input)
                    .chunks_exact(8)
                    .all(|item| matches!(item[0], 1 | 2) && item[6] == 0 && item[7] == 0)
            {
                n.flags |= INSTANCED;
            }
            if kind == SPACE && matches!(ancestor.kind,ROW|COLUMN) {
                self.nodes[parent].flags |= HAS_SPACE;
            }
            self.nodes.push(n);
        }
        // Flex requirements propagate up, stopping at fixed-size frames.
        for k in (1..self.nodes.len()).rev() {
            // A full-height ZStack that extends under both system bars has
            // a finite proposal. An oversized, *unscaled* background image
            // must not push its overlaid controls beyond the screen.
            if self.nodes[k].kind == STACK && self.nodes[k].flags & (X | Y) == X | Y {
                let area = &self.nodes[self.nodes[k].parent];
                if area.kind == SAFE_AREA && (area.bytes == 0 || area.ends_with(&self.input, b"5")
                    || area.ends_with(&self.input, b"7") || area.ends_with(&self.input, b"13"))
                {
                    self.nodes[k].flags |= SCROLL_VIEWPORT;
                }
            }
            // Along a scrolling axis the stack is measured at its ideal
            // size. A flexible tint or shape behind a fixed-height story
            // card must not stretch the entire stack to the viewport.
            if matches!(self.nodes[k].kind, COLUMN | STACK) {
                let area = &self.nodes[self.nodes[k].parent];
                if area.kind == SCROLL
                    && area.data(&self.input).first().is_some_and(|v| v & 255 == b'1' as u32)
                {
                    self.nodes[k].flags &= !Y;
                }
            }
            // A transparent hit target (often a Rectangle in a ZStack)
            // fills its row, not a share of the entire List viewport.
            if matches!(self.nodes[self.nodes[k].parent].kind, LIST | SECTION)
                && !matches!(self.nodes[k].kind, SECTION | SECTION_HEADER | SECTION_FOOTER)
            {
                self.nodes[k].flags &= !Y;
            }
            let n = &mut self.nodes[k];
            n.flags &= !ROW_TEXT_PROPOSAL;
            let capped = if matches!(n.kind, FLEXIBLE | WIDE) && n.flags & SCROLL_VIEWPORT == 0 {
                let finite = n.finite_axes(&self.input);
                let fill_scroll = n.scroll_width && n.kind == WIDE && n.flags & X != 0;
                if (n.sized_cell || fill_scroll) && finite != 0 && n.flags & RESIZABLE_IMAGE == 0 {
                    n.flags |= PROPOSED_FRAME;
                    0
                } else { finite }
            } else { 0 };
            match n.kind {
                DIVIDER => n.flags |= if n.flags & ROW_CHILD != 0 { Y } else { X },
                SECTION_HEADER | SECTION_FOOTER => n.flags = (n.flags | X) & !Y,
                WIDE => n.flags |= X & !capped,
                TOGGLE | FIELD | SLIDER | PROGRESS | SECURE | PICKER | SEGMENTS | GRID
                | TABBAR | FORMATTED_FIELD | INLINE_PICKER | SECTION | WHEEL | SWIPE_ROW => n.flags |= X,
                // ViewThatFits proposes space along the requested axes. The
                // intrinsic size of an oversized alternative must not enlarge it.
                FITTING => {
                    // Axis.Set encodes vertical as 1 and horizontal as 2.
                    // These bits have the opposite order in the scene.
                    let axes = n.data(&self.input).first().copied().unwrap_or(3);
                    n.flags |= ((axes & 1) << 1) | ((axes & 2) >> 1);
                }
                // A horizontal scroller containing intrinsic-height controls
                // does not consume a sibling's vertical proposal.
                SCROLL if n.data(&self.input).first().is_some_and(|v| v & 255 == b'2' as u32) => {
                    // A Color spacer or a Divider can ask for height inside
                    // this strip. It cannot turn an outer vertical stack into
                    // a second height-constrained scrolling viewport.
                    n.flags = (n.flags & !(Y | SCROLL_VIEWPORT)) | X
                }
                SCROLL if n.flags & X == 0 && n.data(&self.input).first().is_some_and(|v| v & 255 == b'1' as u32) => {
                    n.flags |= X | Y | INTRINSIC_SCROLL;
                }
                // A finite image height must not make its clip, overlays and
                // outer stacks occupy all remaining vertical space. Width is
                // still flexible when only maxHeight was specified.
                FLEXIBLE if n.flags & RESIZABLE_IMAGE != 0
                    && n.height_limit(&self.input) > 0 =>
                {
                    n.flags |= BOUNDED_IMAGE;
                    n.flags &= !Y;
                    if n.data(&self.input).first().is_some_and(|v| v & 255 != b'-' as u32) {
                        n.flags &= !X;
                    }
                }
                FLEXIBLE => n.flags |= (X | Y) & !capped,
                SCROLL | EDITOR | PAGE | LIST | GEOMETRY | CANVAS | SHAPE | MAP | PAGER | CHART
                | NAVIGATION | UIHOST | SCENE3D | PHOTO | TABS | TABPAGE => n.flags |= X | Y,
                ASSET | IMAGE
                    if n.data(&self.input).first() != Some(&u32::from_le_bytes(*b"auto")) =>
                {
                    n.flags |= X | Y
                }
                SPACE => n.flags |= if n.flags & ROW_CHILD != 0 { X } else { Y },
                OPACITY => {
                    let value = n.data(&self.input).first().copied().unwrap_or(0);
                    if value == u32::from_le_bytes(*b"0.0\0") || value == b'0' as u32 {
                        n.flags |= TRANSPARENT;
                    }
                }
                // A toolbar has intrinsic height. Its children (for example
                // resizable icons) must not take the page's available height.
                TOOLBAR => n.flags = (n.flags & !Y) | X,
                // A vertically expanding TextField with lineLimit(3...6)
                // grows with its text, not the enclosing form's full height.
                EFFECT if matches!(n.data(&self.input).first(), Some(&prefix) if
                    prefix == u32::from_le_bytes(*b"line") ||
                    prefix == u32::from_le_bytes(*b"mult") && n.data(&self.input).get(1) == Some(&u32::from_le_bytes(*b"ilin"))) => {
                    n.flags &= !Y
                }
                // A Layout places its own subviews. Their flexible axes
                // must not force the layout's parent to expand as well.
                EFFECT if n.data(&self.input).first() == Some(&u32::from_le_bytes(*b"slot")) => {
                    n.flags &= !(X | Y)
                }
                EFFECT if n.data(&self.input).first() == Some(&u32::from_le_bytes(*b"rend")) => {
                    n.flags |= X | Y
                }
                LINE_LIMIT => n.flags |= SHRINK_LABEL,
                EFFECT if n.data(&self.input).first() == Some(&u32::from_le_bytes(*b"minS")) => {
                    n.flags |= SHRINK_LABEL;
                }
                FRAME => {
                    let data = n.data(&self.input);
                    // The two low bits of a frame's first ASCII digit mark fixed dimensions.
                    if let Some(first) = data.first() {
                        let fixed = first & (X | Y);
                        if fixed & X != 0 {
                            n.flags &= !SHRINK_LABEL;
                        }
                        n.flags &= !fixed;
                        if fixed != 0 && n.flags & SQUARE_FRAME != 0 {
                            n.flags &= !(X | Y);
                        }
                    }
                }
                _ => (),
            }
            if n.kind==FLEXIBLE && n.flags & SCROLL_VIEWPORT != 0{
                n.flags|=n.height_limit(&self.input)
            }
            let resizable = (matches!(n.kind, IMAGE | ASSET) && n.flags & (X | Y) != 0)
                || (n.flags & RESIZABLE_IMAGE != 0 && (matches!(n.kind,ACCESSIBILITY|TINT|OPACITY|COLOR)
                    || n.kind == EFFECT && n.data(&self.input).first() == Some(&u32::from_le_bytes(*b"inte"))));
            n.flags &= !RESIZABLE_IMAGE;
            // Beside an explicit Spacer a maxWidth:.infinity label still
            // needs its content's ideal width before sharing the surplus.
            // Peer flexible frames with no spacer remain equal columns.
            let group = n.flags & X != 0
                && (n.flags & IDEAL_ROW != 0 || n.kind == ROW && n.flags & HAS_SPACE == 0
                    || n.kind == WIDE && n.flags & HAS_CHILD != 0);
            let flexible_line = n.kind == ROW && n.flags & (X | HAS_SPACE) == (X | HAS_SPACE);
            let reader_axes=if n.kind==GEOMETRY{X|Y}else{u32::from(n.reader_axes)}
                & n.flags & !capped & (X|Y);
            let reader_first=n.flags & HAS_SPACE != 0 && match n.kind{
                ROW=>reader_axes & X != 0,
                COLUMN=>reader_axes & Y != 0,
                _=>false
            };
            n.flags &= !(IDEAL_ROW | HAS_SPACE);
            if reader_first { n.flags|=READER_FIRST; }
            // A capped shape may fill its own box. Growing the wrappers
            // around it would make a small overlay intercept the whole app.
            let (p, flags, kind) = (n.parent, n.flags & !capped, n.kind);
            // Position receives the whole proposal, but places the child's
            // own intrinsic bounds at the supplied center. An outer rotation
            // must rotate around the proposal, not around a zero-sized box.
            let positioned = kind == OFFSET && n.ends_with(&self.input, b" absolute");
            if flags & ROW_CHILD == 0 {
                n.flags &= !INTRINSIC_SCROLL;
            }
            let circle = kind == SHAPE
                && n.data(&self.input).first() == Some(&u32::from_le_bytes(*b"circ"));
            let square_symbol = kind == IMAGE
                && n.data(&self.input).first() != Some(&u32::from_le_bytes(*b"auto"));
            // A VStack of label/Spacer/value pairs still needs the widest
            // line before a spacer outside that column divides the surplus.
            if flexible_line && self.nodes[p].kind == COLUMN {
                self.nodes[p].flags |= IDEAL_ROW;
            }
            if group {
                match self.nodes[p].kind {
                    ROW if self.nodes[p].flags & HAS_SPACE != 0 => self.nodes[k].flags |= IDEAL_ROW,
                    // A flexible row keeps its ideal width across a
                    // superimposed progress bar and a height-only frame.
                    // An explicit width still clears X during its own pass.
                    COLUMN | STACK | FRAME | PADDING | BACKGROUND | RADIUS | CLIP_SHAPE | SHADOW
                    | MOTION | OPACITY | COLOR | TINT | ACCESSIBILITY => self.nodes[p].flags |= IDEAL_ROW,
                    _ => (),
                }
            }
            if resizable && matches!(self.nodes[p].kind, FLEXIBLE | EFFECT | ACCESSIBILITY | TINT | OPACITY | COLOR) {
                self.nodes[p].flags |= RESIZABLE_IMAGE;
            }
            if (circle || square_symbol) && self.nodes[p].kind == FRAME {
                self.nodes[p].flags |= SQUARE_FRAME;
            }
            // A presentation overlays its content without affecting the parent proposal.
            if p != 0 {
                let ancestor = &mut self.nodes[p];
                if positioned {
                    ancestor.flags |= X | Y;
                }
                if flags & TRANSPARENT == 0 {
                    ancestor.flags &= !TRANSPARENT;
                } else if ancestor.flags & HAS_CHILD == 0
                    && !matches!(ancestor.kind, BACKGROUND | SHEET | LIST | SCROLL | TOOLBAR | PAGE | TABPAGE) {
                    ancestor.flags |= TRANSPARENT;
                }
            }
            self.nodes[p].flags |= HAS_CHILD;
            // Pass through stacks and sizing wrappers. A bounded frame
            // has already consumed its fixed axes. A decoration or a
            // scroller must not change how an outer stack shares space.
            if reader_axes!=0 && matches!(kind, GEOMETRY | COLUMN | ROW | STACK | FRAME | PADDING
                | BACKGROUND | RADIUS | CLIP_SHAPE | SHADOW | MOTION | OPACITY | COLOR | TINT
                | ACCESSIBILITY | WIDE | FLEXIBLE | OFFSET | DISABLED_GROUP){
                self.nodes[p].reader_axes|=reader_axes as u8;
            }
            // A vertical separator follows its row's height, without
            // asking the containing List to stretch that row to fill it.
            if !matches!(kind, SHEET | DECORATION | CANDIDATE)
                && !(kind == DIVIDER && flags & ROW_CHILD != 0)
            {
                if flags & X != 0 && !matches!(self.nodes[p].kind, ROW | STACK | FRAME | WIDE | FLEXIBLE | SCROLL | LIST | PAGE | NAVIGATION | TABS | TABPAGE) {
                    // All width-demanding siblings must agree on a narrow
                    // proposal. A single genuinely expanding child wins.
                    if flags & INTRINSIC_SCROLL == 0 {
                        self.nodes[p].flags &= !INTRINSIC_SCROLL;
                    } else if self.nodes[p].flags & X == 0 {
                        self.nodes[p].flags |= INTRINSIC_SCROLL;
                    }
                }
                self.nodes[p].flags |= flags & (X | Y);
                if p != 0 && flags & SHRINK_LABEL != 0
                    && !matches!(self.nodes[p].kind, ROW | STACK | LIST | SCROLL | PAGE | TOOLBAR | GRID | PAGER)
                {
                    self.nodes[p].flags |= SHRINK_LABEL;
                }
                if p != 0 && flags & Y != 0
                    && (matches!(kind,SCROLL|LIST) || flags & SCROLL_VIEWPORT != 0)
                    && !matches!(self.nodes[p].kind,SHEET|SCROLL|LIST|CANDIDATE|DECORATION) {
                    self.nodes[p].flags |= SCROLL_VIEWPORT;
                    if matches!(self.nodes[p].kind,BACKGROUND|COLOR|OPACITY|TINT|MOTION|ACCESSIBILITY|DISABLED_GROUP) {
                        self.nodes[p].flags |= flags & VIEWPORT_HEIGHT;
                    }
                }
            }
        }
        Ok(())
    }
    // Retain a longest increasing subsequence of old sibling positions. A
    // right rotation then takes one move, regardless of the number of rows.
    // The backward sibling chain lets us compute the equivalent decreasing
    // subsequence without allocating a vector per stable container.
    fn mark_moves(&mut self, parent: usize, tails: &mut Vec<usize>) {
        tails.clear();
        let mut i = self.nodes[parent].last;
        while i != 0 {
            let position = self.nodes[i].old_position;
            if position != 0 {
                let len = tails.partition_point(|&k| self.nodes[k].old_position > position);
                let node = &mut self.nodes[i];
                node.place = true;
                // The preorder matching pass has finished. Reuse its
                // high-water mark for the next retained sibling.
                node.last_retained = if len == 0 { 0 } else { tails[len - 1] };
                if len == tails.len() {
                    tails.push(i)
                } else {
                    tails[len] = i
                }
            }
            i = self.nodes[i].prev;
        }
        let mut keep = tails.last().copied().unwrap_or(0);
        while keep != 0 {
            self.nodes[keep].place = false;
            keep = self.nodes[keep].last_retained;
        }
    }
    fn diff(&mut self) -> Result<(), u32> {
        self.out.clear();
        // Unchanged frames can reuse the action-slot index as well.
        if !self.old.is_empty() && self.input == self.old_input {
            return Ok(());
        }
        self.decode()?;
        self.actions.clear();
        // Stable preorder is the hot path. Build an index only on structural edits.
        let mut lookup = None;
        let mut reordered = Vec::new();
        let mut placements = false;
        let mut retained = 0;
        for i in 1..self.nodes.len() {
            let (before, after) = self.nodes.split_at_mut(i);
            let n = &mut after[0];
            let parent = &mut before[n.parent];
            n.prev = parent.last;
            let identity = (parent.id, n.key, n.kind);
            let same = self.old.get(i).is_some_and(|old| {
                !old.claimed && (self.old[old.parent].id, old.key, old.kind) == identity
            });
            let matched = if same {
                i
            } else if i >= self.old.len() && lookup.is_none() {
                0
            } else {
                let map = lookup.get_or_insert_with(|| {
                    self.old
                        .iter()
                        .enumerate()
                        .skip(1)
                        .map(|(j, o)| ((self.old[o.parent].id, o.key, o.kind), j))
                        .collect::<HashMap<_, _>>()
                });
                map.get(&identity)
                    .copied()
                    .filter(|j| !self.old[*j].claimed)
                    .unwrap_or(0)
            };
            let changed = if matched != 0 {
                let old = &mut self.old[matched];
                old.claimed = true;
                retained += 1;
                n.id = old.id;

                old.flags != n.flags
                    || old.direction != n.direction
                    || old.bytes != n.bytes
                    || old.data(&self.old_input) != n.data(&self.input)
            } else {
                self.next = self.next.checked_add(1).expect("node ID exhaustion");
                n.id = self.next;
                true
            };
            parent.last = i;
            n.old_position = matched;
            let measuring_layout = n.kind == EFFECT && n.data(&self.input).first().is_some_and(|tag|
                *tag == u32::from_le_bytes(*b"slot") || *tag == u32::from_le_bytes(*b"layo"));
            let path_clip=n.kind==CLIP_SHAPE && n.data(&self.input).first()==Some(&clip::TAG);
            if n.action != 0 && (n.flags & DISABLED == 0 || matches!(n.kind, GEOMETRY | CANVAS | PROBE) || measuring_layout || path_clip) {
                self.actions.insert(n.id, n.action);
            }
            if changed {
                let direction = match n.direction { 2 => RTL, 1 => LTR, _ => 0 };
                self.out.extend([SET, n.id, n.kind | direction, n.flags]);
                if path_clip {
                    clip::append_patch(&mut self.out,n.data(&self.input));
                } else {
                    self.out.push(n.bytes as u32);
                    self.out.extend_from_slice(n.data(&self.input));
                }
            }
            if matched == 0 {
                placements = true;
                n.place = true;
            } else if parent.last_retained != usize::MAX {
                if matched < parent.last_retained {
                    reordered.push(n.parent);
                    parent.last_retained = usize::MAX;
                } else {
                    parent.last_retained = matched;
                }
            }
        }
        if placements || !reordered.is_empty() {
            let mut tails = Vec::new();
            for parent in reordered {
                self.mark_moves(parent, &mut tails);
            }
            // Insert new and moved siblings in final order. Their predecessor
            // is then already present, even when it was itself just moved.
            for n in self.nodes.iter().skip(1).filter(|node| node.place) {
                self.out
                    .extend([PLACE, n.id, self.nodes[n.parent].id, self.nodes[n.prev].id]);
            }
        }
        if retained + 1 < self.old.len() {
            for old in self.old.iter().skip(1).rev() {
                if !old.claimed {
                    self.out.extend([REMOVE, old.id]);
                }
            }
        }
        std::mem::swap(&mut self.input, &mut self.old_input);
        std::mem::swap(&mut self.nodes, &mut self.old);
        Ok(())
    }
}

thread_local! {static ENGINE:RefCell<Scene>=RefCell::new(Scene::default());}
// Pointers are borrowed until the next allocation. JS refreshes views after every WASM call.
#[no_mangle]
pub extern "C" fn reserve(words: usize) -> *mut u32 {
    if words > MAX_WORDS {
        return std::ptr::null_mut();
    }
    ENGINE.with_borrow_mut(|s| {
        s.input.resize(words, 0);
        s.input.as_mut_ptr()
    })
}
#[no_mangle]
pub extern "C" fn commit() -> i32 {
    ENGINE.with_borrow_mut(|s| match s.diff() {
        Ok(()) => s.out.len() as i32,
        Err(code) => -(code as i32),
    })
}
#[no_mangle]
pub extern "C" fn commands() -> *const u32 {
    ENGINE.with_borrow(|s| s.out.as_ptr())
}
#[no_mangle]
pub extern "C" fn action(id: u32) -> u32 {
    ENGINE.with_borrow(|s| s.actions.get(&id).copied().unwrap_or(0))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn record(kind: u32, parent: u32, key: u32, action: u32, value: &str) -> Vec<u32> {
        let mut data = vec![kind, parent, key, 0, action, value.len() as u32];
        for chunk in value.as_bytes().chunks(4) {
            let mut bytes = [0; 4];
            bytes[..chunk.len()].copy_from_slice(chunk);
            data.push(u32::from_le_bytes(bytes));
        }
        data
    }
    fn list(keys: &[u32]) -> Vec<u32> {
        let mut data = record(4, 0, 1, 0, "");
        for (i, key) in keys.iter().enumerate() {
            data.extend(record(2, 1, *key, i as u32 + 1, ""));
        }
        data
    }
    #[test]
    fn rows_with_a_trailing_spacer_reserve_their_nested_columns_content() {
        for outer in [false, true] {
            let mut nodes = vec![
                record(ROW, 0, 1, 0, "8 center"),
                record(PADDING, 1, 2, 0, "0 0 0 4"),
                record(COLUMN, 2, 3, 0, "6 leading"),
                record(ROW, 3, 4, 0, "8 center"),
                record(TEXT, 4, 5, 0, "Title"),
                record(SPACE, 4, 6, 0, "0"),
                record(TEXT, 4, 7, 0, "120.00"),
            ];
            if outer {nodes.push(record(SPACE, 1, 8, 0, "0"))}
            let mut scene = Scene{input:nodes.concat(),..Scene::default()};
            scene.diff().unwrap();
            for (index,node) in scene.old.iter().enumerate() {
                assert_eq!(node.flags & IDEAL_ROW != 0, outer && index == 2);
            }
        }
    }
    #[test]
    fn no_op_and_utf8_change() {
        let mut s = Scene::default();
        for _ in 0..2 {
            s.input = record(1, 0, 55, 0, "林🌊");
            s.diff().unwrap();
        }
        assert!(s.out.is_empty());
        s.input = record(1, 0, 55, 0, "雨");
        s.diff().unwrap();
        assert_eq!(&s.out[..5], &[SET, 1, 1, 0, 3]);
        assert_eq!(s.out.len(), 6);
    }
    #[test]
    fn small_patch_for_large_prepend() {
        let mut s = Scene {
            input: list(&(1..2001).collect::<Vec<_>>()),
            ..Scene::default()
        };
        s.diff().unwrap();
        s.input = list(&(0..2001).collect::<Vec<_>>());
        s.diff().unwrap();
        assert_eq!(s.out.len(), 9);
        assert_eq!(s.actions.get(&2), Some(&2));
        s.input = list(&(1..2001).collect::<Vec<_>>());
        s.diff().unwrap();
        assert_eq!(s.out, vec![REMOVE, 2002]);
        assert!(!s.actions.contains_key(&2002));
    }
    #[test]
    fn rotating_two_thousand_rows_moves_one_element() {
        let mut keys = (1..=2000).collect::<Vec<_>>();
        let mut s = Scene {
            input: list(&keys),
            ..Scene::default()
        };
        s.diff().unwrap();
        keys.rotate_right(1);
        s.input = list(&keys);
        s.diff().unwrap();
        assert_eq!(s.out, [PLACE, 2001, 1, 0]);
        keys.rotate_left(1);
        s.input = list(&keys);
        s.diff().unwrap();
        assert_eq!(s.out, [PLACE, 2001, 1, 2000]);
        assert_eq!(s.actions.get(&2001), Some(&2000));
    }
    #[test]
    fn shuffled_rows_retain_identity_and_order() {
        let mut s = Scene::default();
        let mut rows = Vec::new();
        let mut seed = 11u32;
        for _ in 0..300 {
            let mut keys: Vec<u32> = (1..=30).collect();
            for i in 0..keys.len() {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                keys.swap(i, seed as usize % (i + 1));
            }
            keys.truncate((seed % 31) as usize);
            let old: HashMap<_, _> = s.old.iter().skip(2).map(|n| (n.key, n.id)).collect();
            s.input = list(&keys);
            s.diff().unwrap();
            let mut i = 0;
            while i < s.out.len() {
                let id = s.out[i + 1];
                match s.out[i] {
                    SET => i += 5,
                    PLACE => {
                        if s.out[i + 2] == 1 {
                            rows.retain(|x| *x != id);
                            let anchor = s.out[i + 3];
                            let pos = if anchor == 0 {
                                0
                            } else {
                                rows.iter().position(|x| *x == anchor).unwrap() + 1
                            };
                            rows.insert(pos, id);
                        }
                        i += 4
                    }
                    REMOVE => {
                        rows.retain(|x| *x != id);
                        i += 2
                    }
                    _ => panic!(),
                }
            }
            assert_eq!(rows, s.old.iter().skip(2).map(|n| n.id).collect::<Vec<_>>());
            for n in s.old.iter().skip(2) {
                if let Some(id) = old.get(&n.key) {
                    assert_eq!(*id, n.id)
                }
            }
        }
    }
    #[test]
    fn invalid_frame_does_not_poison_next_diff() {
        let mut s = Scene {
            input: list(&[1, 2]),
            ..Scene::default()
        };
        s.diff().unwrap();
        for malformed in [
            vec![1],
            record(3, 1, 1, 0, ""),
            vec![1, 0, 1, 0, 0, u32::MAX],
            record(0, 0, 1, 0, ""),
        ] {
            s.input = malformed;
            assert!(s.diff().is_err());
        }
        s.input = list(&[1, 2]);
        s.diff().unwrap();
        assert!(s.out.is_empty());
    }
    #[test]
    fn direction_changes_update_only_boundaries_without_remounting() {
        let views = |dir| [
            record(COLUMN | dir, 0, 1, 0, ""),
            record(ROW | dir, 1, 2, 0, ""),
            record(TEXT | dir, 2, 3, 0, "Title"),
            record(TEXT, 2, 4, 0, "English"),
            record(SHEET | dir, 0, 5, 1, ""),
        ].concat();
        let mut s = Scene { input: views(0), ..Scene::default() };
        s.diff().unwrap();
        let ids: Vec<_> = s.old.iter().map(|n| n.id).collect();
        s.input = views(RTL);
        s.diff().unwrap();
        assert_eq!(s.old.iter().map(|n| n.id).collect::<Vec<_>>(), ids);
        assert_eq!(s.out.len(), 17);
        assert_eq!(&s.out[0..3], &[SET, ids[1], COLUMN | RTL]);
        assert_eq!(&s.out[5..8], &[SET, ids[4], TEXT | LTR]);
        assert_eq!(&s.out[12..15], &[SET, ids[5], SHEET | RTL]);
        s.input = views(0);
        s.diff().unwrap();
        assert_eq!(s.out.len(), 17);
        assert_eq!(s.out[2], COLUMN);
        assert_eq!(s.out[7], TEXT);
        assert_eq!(s.out[14], SHEET);
    }
    #[test]
    fn scroll_content_keeps_ideal_height_while_a_card_overlay_fills_its_frame() {
        let mut scene = Scene {
            input: [
                record(SCROLL, 0, 1, 0, "1 1"),
                record(COLUMN, 1, 2, 0, "center 8"),
                record(STACK, 2, 3, 0, "bottom"),
                record(FRAME, 3, 4, 0, "3 358 250 center"),
                record(PHOTO, 4, 5, 0, ""),
                record(SHAPE, 3, 6, 0, "rect"),
            ].concat(),
            ..Scene::default()
        };
        scene.diff().unwrap();
        assert_eq!(scene.old[1].flags & (X | Y), X | Y);
        assert_eq!(scene.old[2].flags & (X | Y), X);
        assert_eq!(scene.old[3].flags & (X | Y), X | Y);
        assert_eq!(scene.old[4].flags & (X | Y), 0);
    }
    #[test]
    fn fitting_maps_swiftui_axes_to_layout_dimensions() {
        for (axes, expected) in [("1", Y), ("2", X), ("3", X | Y)] {
            let mut scene = Scene { input: record(FITTING, 0, 1, 0, axes), ..Scene::default() };
            scene.diff().unwrap();
            assert_eq!(scene.old[1].flags & (X | Y), expected);
        }
    }
    #[test]
    fn scroll_viewport_reaches_wrapping_stacks_but_stops_at_a_fixed_height() {
        let mut scene=Scene{
            input:[
                record(STACK,0,1,0,"center"),
                record(FRAME,1,2,0,"2 -1 260 center"),
                record(NAVIGATION,2,3,0,""),
                record(PAGE,3,4,0,""),
                record(STACK,4,5,0,"center"),
                record(SCROLL,5,6,0,"1 1"),
            ].concat(),
            ..Scene::default()
        };
        scene.diff().unwrap();
        assert_eq!(scene.old[1].flags & SCROLL_VIEWPORT,0);
        assert_eq!(scene.old[2].flags & Y,0);
        for i in 3..=5 {assert_eq!(scene.old[i].flags & SCROLL_VIEWPORT,SCROLL_VIEWPORT)}
    }
    #[test]
    fn spacers_yield_to_nested_readers_but_stop_at_explicit_dimensions() {
        for (frame, fills_row) in [("0 -1 -1",true),("2 -1 40",true),("1 100 -1",false),("3 100 40",false)] {
            let mut s=Scene{
                input:[
                    record(ROW,0,1,0,"8 center"),record(SPACE,1,2,0,"0"),
                    record(FRAME,1,3,0,frame),record(COLUMN,3,4,0,"center 0"),
                    record(SPACE,4,5,0,"0"),record(GEOMETRY,4,6,1,""),record(SPACE,4,7,0,"0"),
                    record(SPACE,1,8,0,"0")
                ].concat(),..Scene::default()
            };
            s.diff().unwrap();
            assert_eq!(s.old[1].flags&READER_FIRST!=0,fills_row,"{frame}");
            assert_ne!(s.old[4].flags&READER_FIRST,0);
        }
    }
    #[test]
    fn toolbar_keeps_intrinsic_height_and_overlays_do_not_resize_it() {
        let mut s = Scene {
            input: [
                record(TOOLBAR, 0, 1, 0, "top"),
                record(SPACE, 1, 2, 0, "0"),
                record(IMAGE, 1, 3, 0, "fit"),
                record(SHEET, 0, 4, 1, "menu 5"),
                record(LIST, 4, 5, 0, ""),
            ]
            .concat(),
            ..Scene::default()
        };
        s.diff().unwrap();
        assert_eq!(s.old[0].flags, X | HAS_CHILD);
        assert_eq!(s.old[1].flags, X | HAS_CHILD);
        assert_eq!(s.old[2].flags, X | ROW_CHILD);
        assert_eq!(s.old[4].flags, X | Y | HAS_CHILD);
    }
    #[test]
    fn limited_editor_does_not_expand_the_section() {
        let mut scene = Scene {
            input: [
                record(SECTION, 0, 1, 0, ""),
                record(EFFECT, 1, 2, 0, "lines 3 6"),
                record(EDITOR, 2, 3, 1, "Notes\0Body"),
            ].concat(),
            ..Scene::default()
        };
        scene.diff().unwrap();
        assert_eq!(scene.old[1].flags,X|HAS_CHILD);
        assert_eq!(scene.old[2].flags,X|HAS_CHILD);
        assert_eq!(scene.old[3].flags,X|Y);
    }
    #[test]
    fn finite_maxima_keep_tap_targets_and_rows_intrinsic() {
        let mut scene = Scene {
            input: [
                record(COLUMN, 0, 1, 0, "center 0"),
                record(FLEXIBLE, 1, 2, 0, "44 44 bottomTrailing"),
                record(SHAPE, 2, 3, 0, "rect"),
                record(FLEXIBLE, 1, 4, 0, "-1 60 leading"),
                record(TEXT, 4, 5, 0, "title"),
                record(WIDE, 1, 6, 0, "300 center"),
                record(TEXT, 6, 7, 0, "footer"),
            ].concat(),
            ..Scene::default()
        };
        scene.diff().unwrap();
        assert_eq!(scene.old[1].flags & (X | Y), X);
        assert_eq!(scene.old[2].flags & (X | Y), X | Y);
        assert_eq!(scene.old[4].flags & (X | Y), X);
        assert_eq!(scene.old[6].flags & (X | Y), 0);
    }
    #[test]
    fn grid_proposal_can_shrink_a_card_below_its_maximum() {
        let mut scene = Scene {
            input: [
                record(GRID, 0, 1, 0, ""),
                record(EFFECT, 1, 2, 0, "fit 1"),
                record(CLIP_SHAPE, 2, 3, 0, ""),
                record(FLEXIBLE, 3, 4, 0, "400 500 center"),
                record(GEOMETRY, 4, 5, 0, ""),
            ].concat(),
            ..Scene::default()
        };
        scene.diff().unwrap();
        assert_eq!(scene.old[3].flags & (X | Y), X | Y);
        assert_ne!(scene.old[4].flags & PROPOSED_FRAME, 0);
    }
    #[test]
    fn full_bleed_stacks_accept_the_viewport_through_wrappers() {
        for (edges, expected) in [("15", true), ("", true), ("5", true), ("7", true), ("13", true), ("4", false), ("0", false)] {
            let mut scene = Scene {
                input: [
                    record(MOTION, 0, 1, 0, ""),
                    record(SAFE_AREA, 1, 2, 0, edges),
                    record(STACK, 2, 3, 0, "center"),
                    record(FLEXIBLE, 3, 4, 0, "-1 -1 center"),
                    record(ASSET, 4, 5, 0, "wallpaper"),
                ].concat(),
                ..Scene::default()
            };
            scene.diff().unwrap();
            for node in &scene.old[1..=3] {
                assert_eq!(node.flags & SCROLL_VIEWPORT != 0, expected);
            }
            assert_eq!(scene.old[4].flags & SCROLL_VIEWPORT, 0);
        }
    }
    #[test]
    fn a_capped_scroll_proposes_its_limit_through_visual_modifiers() {
        let mut scene=Scene{
            input:[
                record(4,0,1,0,"center 0"),
                record(BACKGROUND,1,2,0,"#ffaa33ff"),
                record(FLEXIBLE,2,3,0,"-1 340.5 center"),
                record(SCROLL,3,4,0,"1 1"),
            ].concat(),
            ..Scene::default()
        };
        scene.diff().unwrap();
        assert_eq!(scene.old[1].flags & VIEWPORT_HEIGHT,0);
        assert_eq!(scene.old[2].flags >> 16,1362);
        assert_eq!(scene.old[3].flags >> 16,1362);
    }
    #[test]
    fn capped_images_do_not_enlarge_button_styles() {
        let mut scene = Scene {
            input: [
                record(ROW, 0, 1, 0, "8 center"),
                record(COLOR, 1, 2, 0, "white"),
                record(FLEXIBLE, 2, 3, 0, "64 64 center"),
                record(EFFECT, 3, 4, 0, "interpolation none"),
                record(ASSET, 4, 5, 0, "contain artwork"),
                record(FLEXIBLE, 1, 6, 0, "-1 120 center"),
                record(IMAGE, 6, 7, 0, "contain star"),
            ].concat(),
            ..Scene::default()
        };
        scene.diff().unwrap();
        for i in [2, 3] { assert_eq!(scene.old[i].flags & (X | Y), 0); }
        for i in [4, 5, 7] { assert_eq!(scene.old[i].flags & (X | Y), X | Y); }
        assert_eq!(scene.old[6].flags & (X | Y), X);
        assert!(scene.old.iter().all(|n| n.flags & RESIZABLE_IMAGE == 0));
    }
    #[test]
    fn capped_named_art_keeps_width_without_stretching_decorations(){
        let mut scene=Scene{
            input:[
                record(CLIP_SHAPE,0,1,0,""),
                record(FLEXIBLE,1,2,0,"-1 300 center"),
                record(ACCESSIBILITY,2,3,0,"label Header"),
                record(ASSET,3,4,0,"cover\0header"),
            ].concat(),
            ..Scene::default()
        };
        scene.diff().unwrap();
        for i in 1..=2 {assert_eq!(scene.old[i].flags & (X | Y),X)}
        assert_eq!(scene.old[3].flags & (X | Y),X|Y);
    }
    #[test]
    fn positioned_label_keeps_size_but_offers_axes_to_transform() {
        let mut scene = Scene {
            input: [
                record(STACK, 0, 1, 0, "center"),
                record(EFFECT, 1, 2, 0, "rotate3D"),
                record(OFFSET, 2, 3, 0, "31.7 101.5 absolute"),
                record(TEXT, 3, 4, 0, "value"),
                record(EFFECT, 1, 5, 0, "rotate3D"),
                record(OFFSET, 5, 6, 0, "31.7 101.5"),
                record(TEXT, 6, 7, 0, "other"),
            ].concat(),
            ..Scene::default()
        };
        scene.diff().unwrap();
        assert_eq!(scene.old[2].flags & (X | Y), X | Y);
        for i in 3..=7 { assert_eq!(scene.old[i].flags & (X | Y), 0); }
    }
    #[test]
    fn multiline_text_field_has_intrinsic_height_in_a_collection() {
        let mut scene = Scene {
            input: [
                record(STACK, 0, 1, 0, "leading 0"),
                record(EFFECT, 1, 2, 0, "collectionRow 0 0"),
                record(EFFECT, 2, 3, 0, "multilineField"),
                record(EDITOR, 3, 4, 0, ""),
                record(EDITOR, 0, 5, 0, ""),
            ].concat(),
            ..Scene::default()
        };
        scene.diff().unwrap();
        for i in 1..=3 { assert_eq!(scene.old[i].flags & (X | Y), X); }
        assert_eq!(scene.old[5].flags & (X | Y), X | Y);
    }
    #[test]
    fn row_proposes_remaining_width_through_text_styles_only() {
        let mut scene = Scene {
            input: [
                record(ROW, 0, 1, 0, "8 center"),
                record(COLOR, 1, 2, 0, "red"),
                record(IMAGE, 2, 3, 0, "auto info.circle"),
                record(COLOR, 1, 4, 0, "white"),
                record(FONT, 4, 5, 0, "caption"),
                record(TEXT, 5, 6, 0, "A paragraph in a compact list cell."),
                record(EFFECT, 1, 7, 0, "fixedSize 3"),
                record(TEXT, 7, 8, 0, "Fixed width"),
                record(EFFECT, 1, 9, 0, "fixedSize 2"),
                record(COLOR, 9, 10, 0, "black"),
                record(TEXT, 10, 11, 0, "A vertically fixed paragraph"),
                record(EFFECT, 1, 12, 0, "fixedSize 1"),
                record(TEXT, 12, 13, 0, "Also fixed width"),
            ].concat(),
            ..Scene::default()
        };
        scene.diff().unwrap();
        for (i, node) in scene.old.iter().enumerate() {
            assert_eq!(node.flags & SHRINK_LABEL != 0, (4..=6).contains(&i) || (9..=11).contains(&i));
            assert_eq!(node.flags & ROW_TEXT_PROPOSAL, 0);
        }
    }
    #[test]
    fn overlay_rows_keep_their_ideal_width_through_height_only_frames() {
        for (frame, flexible) in [("2 -1 32 center", true), ("3 100 32 center", false)] {
            let input = vec![
                record(ROW, 0, 1, 0, "8 center"),
                record(COLUMN, 1, 2, 0, "0 center"),
                record(FRAME, 2, 3, 0, frame),
                record(STACK, 3, 4, 0, "center"),
                record(PROGRESS, 4, 5, 0, "0.5 1"),
                record(ROW, 4, 6, 0, "0 center"),
                record(WIDE, 6, 7, 0, "leading"),
                record(TEXT, 7, 8, 0, "59:59"),
                record(SPACE, 1, 9, 0, "0"),
            ];
            let mut scene = Scene { input: input.concat(), ..Scene::default() };
            scene.diff().unwrap();
            assert_eq!(scene.old[2].flags & IDEAL_ROW != 0, flexible);
        }
    }

    #[test]
    fn wide_label_keeps_ideal_width_only_beside_a_spacer() {
        for spacer in [true,false] {
            let mut input=vec![
                record(ROW,0,1,0,"12 center"),
                record(WIDE,1,2,0,"leading"),
                record(STACK,2,3,0,"leading 2"),
                record(TEXT,3,4,0,"Merchant name"),
            ];
            input.push(record(if spacer {SPACE} else {WIDE},1,5,0,"0"));
            input.push(record(TEXT,1,6,0,"100.00"));
            let mut scene=Scene{input:input.concat(),..Scene::default()};
            scene.diff().unwrap();
            assert_eq!(scene.old[2].flags&IDEAL_ROW!=0,spacer);
        }
    }
    #[test]
    fn nested_control_groups_keep_ideal_width_beside_spacers_in_either_order() {
        for left in [true,false] {
            let parent = if left { 3 } else { 2 };
            let mut nodes = vec![record(ROW,0,1,0,"8 center")];
            if left {nodes.push(record(SPACE,1,7,0,"0"))}
            nodes.extend([
                record(CLIP_SHAPE,1,2,0,""),
                record(PADDING,parent,3,0,"2 2 2 2"),
                record(ROW,parent+1,4,0,"0 center"),
                record(WIDE,parent+2,5,0,""),
                record(WIDE,parent+2,6,0,""),
            ]);
            if !left {nodes.push(record(SPACE,1,7,0,"0"))}
            let mut scene = Scene{input:nodes.concat(),..Scene::default()};
            scene.diff().unwrap();
            for (index,node) in scene.old.iter().enumerate() {
                assert_eq!(node.flags & IDEAL_ROW != 0, index == parent as usize);
                assert_eq!(node.flags & HAS_SPACE,0);
            }
        }
    }
    #[test]
    fn shrinking_titles_do_not_compress_fixed_flanking_controls() {
        let mut scene=Scene{
            input:[
                record(ROW,0,1,0,"8 center"),
                record(FRAME,1,2,0,"3 44 44 center"),
                record(EFFECT,2,3,0,"minScale 0.6"),
                record(4,1,4,0,"center 4"),
                record(EFFECT,4,5,0,"number up"),
                record(EFFECT,5,6,0,"minScale 0.7"),
            ].concat(),
            ..Scene::default()
        };
        scene.diff().unwrap();
        for i in [1,2] {assert_eq!(scene.old[i].flags & SHRINK_LABEL,0)}
        for i in 4..=6 {assert_eq!(scene.old[i].flags & SHRINK_LABEL,SHRINK_LABEL)}
    }
    #[test]
    fn horizontal_scroller_does_not_collapse_content_in_a_vertical_scroll() {
        let mut scene=Scene {
            input:[
                record(SCROLL,0,1,0,"1 0"),
                record(4,1,2,0,"center 12"),
                record(EFFECT,2,3,0,"glass"),
                record(SCROLL,3,4,0,"2 0"),
                record(FRAME,4,5,0,"1 18 -1 center"),
                record(SHAPE,5,6,0,"rect #00000000 0"),
            ].concat(),
            ..Scene::default()
        };
        scene.diff().unwrap();
        assert_eq!(scene.old[1].flags, X | Y | HAS_CHILD);
        for i in 2..=4 {assert_eq!(scene.old[i].flags, X | HAS_CHILD)}
    }
    #[test]
    fn horizontal_strip_and_wheel_have_intrinsic_height() {
        let mut s = Scene {
            input: [
                record(SCROLL, 0, 1, 0, "2 0"),
                record(ROW, 1, 2, 0, "4 center"),
                record(WHEEL, 0, 3, 1, "0\0From\0cm\0m"),
                record(SCROLL, 0, 4, 0, "1 0"),
            ]
            .concat(),
            ..Scene::default()
        };
        s.diff().unwrap();
        assert_eq!(s.old[1].flags, X | HAS_CHILD);
        assert_eq!(s.old[3].flags, X);
        assert_eq!(s.old[4].flags, X | Y);
    }
    #[test]
    fn transparency_requires_every_child_and_distinguishes_nearly_clear() {
        let mut s = Scene {
            input: [
                record(STACK,0,1,0,"center"),
                record(1,1,2,0,"Visible"),
                record(MOTION,1,3,0,"1"),
                record(STACK,3,4,0,"center"),
                record(OPACITY,4,5,0,"0.0"),
                record(1,5,6,0,"Hidden"),
                record(OPACITY,4,7,0,"0.0"),
                record(1,7,8,0,"Hidden"),
                record(OPACITY,1,9,0,"0.0001"),
            ].concat(),
            ..Scene::default()
        };
        s.diff().unwrap();
        for i in [1,2,9] {assert_eq!(s.old[i].flags & TRANSPARENT,0);}
        for i in [3,4,5,7] {assert_ne!(s.old[i].flags & TRANSPARENT,0);}
    }
    #[test]
    fn only_intrinsic_scroll_columns_hug_in_a_row() {
        let mut s = Scene {
            input: [
                record(ROW,0,1,0,"8 top"),
                record(4,1,2,0,"leading 8"),
                record(DISABLED_GROUP,2,3,0,"1"),
                record(SCROLL,3,4,0,"1 0"),
                record(1,4,5,0,"Heading"),
                record(SCROLL,1,6,0,"3 0"),
                record(4,1,7,0,"leading 8"),
                record(SCROLL,7,8,0,"1 0"),
                record(SLIDER,7,9,0,"0 1 any .5"),
            ].concat(),
            ..Scene::default()
        };
        s.diff().unwrap();
        assert_ne!(s.old[2].flags & INTRINSIC_SCROLL,0);
        for i in [1,3,4,6,7,8] {assert_eq!(s.old[i].flags & INTRINSIC_SCROLL,0);}
    }
    #[test]
    fn adaptive_candidates_dont_expand_the_parent_proposal() {
        let mut s = Scene {
            input: [
                record(FITTING, 0, 1, 0, "2"),
                record(CANDIDATE, 1, 2, 0, ""),
                record(LIST, 2, 3, 0, ""),
                record(CANDIDATE, 1, 4, 0, ""),
                record(FORMATTED_FIELD, 4, 5, 1, "Amount\0.53"),
                record(INLINE_PICKER, 4, 6, 2, "0\0Count\0one\0two"),
            ]
            .concat(),
            ..Scene::default()
        };
        s.diff().unwrap();
        assert_eq!(s.old[1].flags, X | HAS_CHILD);
        assert_eq!(s.old[2].flags, X | Y | HAS_CHILD);
        assert_eq!(s.old[4].flags, X | HAS_CHILD);
        assert_eq!(s.old[5].flags, X);
        assert_eq!(s.old[6].flags, X);
    }
    #[test]
    fn height_framed_divider_still_uses_the_enclosing_row_axis() {
        let mut s = Scene {
            input: [
                record(ROW, 0, 1, 0, "8 center"),
                record(FRAME, 1, 2, 0, "2 -1 24"),
                record(DIVIDER, 2, 3, 0, ""),
            ].concat(),
            ..Scene::default()
        };
        s.diff().unwrap();
        assert_eq!(s.old[3].flags & (X | Y | ROW_CHILD), Y | ROW_CHILD);
        assert_eq!(s.old[2].flags & X, 0);
    }
    #[test]
    fn fixed_circle_and_separator_dont_expand_a_list_row() {
        let mut s = Scene {
            input: [
                record(ROW, 0, 1, 0, "8 center"),
                record(FRAME, 1, 2, 0, "1 27 -1"),
                record(SHAPE, 2, 3, 0, "circle #fff 0"),
                record(DIVIDER, 1, 4, 0, ""),
            ].concat(),
            ..Scene::default()
        };
        s.diff().unwrap();
        assert_eq!(s.old[1].flags & (X|Y),0);
        assert_eq!(s.old[2].flags & (X|Y|SQUARE_FRAME),SQUARE_FRAME);
        assert_eq!(s.old[4].flags & Y,Y);
    }
    #[test]
    fn disabled_subtree_and_frame_constraints() {
        let mut s = Scene {
            input: [
                record(18, 0, 1, 0, "true"),
                record(15, 1, 2, 0, "1 80 -1"),
                record(3, 2, 3, 1, "0Test"),
            ]
            .concat(),
            ..Scene::default()
        };
        s.diff().unwrap();
        assert!(s.actions.is_empty());
        assert_eq!(s.old[3].flags, X | DISABLED);
        assert_eq!(s.old[2].flags, DISABLED | HAS_CHILD);
        s.input = [
            record(18, 0, 1, 0, "false"),
            record(15, 1, 2, 0, "0 -1 -1"),
            record(3, 2, 3, 1, "0Test"),
        ]
        .concat();
        s.diff().unwrap();
        assert_eq!(s.old[1].flags, X | HAS_CHILD);
        assert_eq!(s.actions.get(&3), Some(&1));
    }
}
