import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { parseChart, Reply } from "./reply";

test("raw HTML in a reply is never rendered", () => {
  const html = renderToStaticMarkup(createElement(Reply, { text: 'Hi <b>bold</b> <img src=x onerror="alert(1)"> **ok**', done: true }));
  expect(html).not.toMatch(/<b>|<img|onerror/);
  expect(html).toContain("<strong>ok</strong>");
});

test("chart blocks must hold labelled numbers", () => {
  expect(parseChart('{"title":"Spending","series":"Spending","columns":[{"label":"Oct","value":117.46},{"label":"Nov","value":-5}]}')).toMatchObject({
    title: "Spending",
    series: "Spending",
    columns: [{ key: "0", short: "Oct", value: 117.46 }, { key: "1", short: "Nov", value: -5 }],
  });
  expect(parseChart("{")).toBeNull();
  expect(parseChart('{"columns":[]}')).toBeNull();
  expect(parseChart('{"columns":[{"label":"Oct","value":"117"}]}')).toBeNull();
  expect(parseChart('{"columns":[{"label":"Oct","value":1}]}')?.series).toBe("Value");
});
