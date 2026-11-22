/*
 * Copyright (c) 1986-2024 Ecmel Ercan (https://ecmel.dev/)
 * Licensed under the MIT License
 */

const { parsers } = require("prettier/parser-html");

// Elements whose content is left untouched, EJS included.
const RAW = /^<(script|style|textarea|title)(?=[\s/>])/i;

function ejsEnd(text, start) {
  const end = text.indexOf("%>", start + 2);
  return end < 0 ? text.length : end + 2;
}

function fill(length) {
  return "_".repeat(length);
}

// Replaces EJS tags with placeholders of the same length so that every
// offset in the parsed AST still points at the original text.
function mask(text) {
  let out = "";
  let i = 0;
  const ranges = [];

  const copyTo = (end) => {
    out += text.slice(i, end);
    i = end;
  };

  // Opening tag: EJS becomes attribute-safe filler.
  const tag = () => {
    let quote = null;
    while (i < text.length) {
      if (text.startsWith("<%%", i)) {
        copyTo(i + 3);
      } else if (text.startsWith("<%", i)) {
        const end = ejsEnd(text, i);
        ranges.push([i, end]);
        out += fill(end - i);
        i = end;
      } else {
        const c = text[i];
        if (quote) {
          if (c === quote) quote = null;
        } else if (c === '"' || c === "'") {
          quote = c;
        } else if (c === ">") {
          copyTo(i + 1);
          return;
        }
        copyTo(i + 1);
      }
    }
  };

  const skipTo = (str) => {
    const end = text.indexOf(str, i);
    copyTo(end < 0 ? text.length : end + str.length);
  };

  while (i < text.length) {
    if (text.startsWith("<%%", i)) {
      copyTo(i + 3);
    } else if (text.startsWith("<%", i)) {
      const end = ejsEnd(text, i);
      out += "<!" + fill(end - i - 4) + "!>";
      i = end;
    } else if (text.startsWith("<!--", i)) {
      skipTo("-->");
    } else if (text[i] === "<" && /[a-zA-Z]/.test(text[i + 1] || "")) {
      const raw = RAW.exec(text.slice(i, i + 12));
      tag();
      if (raw) {
        const close = text.toLowerCase().indexOf("</" + raw[1].toLowerCase(), i);
        copyTo(close < 0 ? text.length : close);
      }
    } else if (text[i] === "<" && /[/!?]/.test(text[i + 1] || "")) {
      skipTo(">");
    } else {
      copyTo(i + 1);
    }
  }

  return { text: out, ranges };
}

// Attributes containing EJS are printed verbatim from the original text.
function restore(node, original, ranges) {
  for (const attr of node.attrs || []) {
    const start = attr.sourceSpan.start.offset;
    const end = attr.sourceSpan.end.offset;
    if (ranges.some(([s, e]) => s < end && e > start)) {
      attr.name = original.slice(start, end);
      attr.value = null;
      attr.namespace = null;
      attr.hasExplicitNamespace = false;
    }
  }
  for (const child of node.children || []) {
    restore(child, original, ranges);
  }
}

function parse(text, options, legacy) {
  const masked = mask(text);
  const ast = parsers.html.parse(masked.text, options, legacy);
  if (masked.ranges.length) restore(ast, text, masked.ranges);
  return ast;
}

module.exports = {
  languages: [
    {
      name: "EJS",
      parsers: ["html"],
      extensions: [".ejs"],
    },
  ],
  parsers: {
    html: {
      ...parsers.html,
      parse,
    },
  },
};
