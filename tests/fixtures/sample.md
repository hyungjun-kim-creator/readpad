---
title: 견본 문서
tags: [readpad, 견본]
date: 2026-12-24
---

<h1 align="center">견본 문서</h1>

<p align="center">문서에 나올 수 있는 요소를 한곳에 모았습니다.</p>

# 제목 1단계

이 문서는 화면의 모습을 눈으로 확인하는 데 씁니다. **굵게**, *기울임*, ***굵은 기울임***, ~~취소선~~, `한 줄 코드`, [웹 링크](https://example.com), [문서 안 링크](#코드), [다른 문서](other.md)가 들어 있습니다. 긴 문단은 낱말 단위로 줄이 바뀌어야 하고, 한글 낱말이 줄 끝에서 잘리면 안 됩니다. 문서를 읽는 동안 눈이 편해야 좋은 문서 화면입니다.

## 제목 2단계: `코드`와 [링크](https://example.com)

### 제목 3단계

#### 제목 4단계

##### 제목 5단계

###### 제목 6단계

---

## 목록과 인용

- 순서 없는 목록
- 두 번째 항목
  - 겹친 항목
    - 더 겹친 항목
  - 다시 둘째 단계
- 세 번째 항목

1. 순서 있는 목록
2. 두 번째 항목
   1. 겹친 번호
   2. 또 하나
3. 세 번째 항목

- [x] 문서 열기
- [ ] 문서 저장하기
  - [ ] 겹친 확인 항목

> 인용한 글입니다. 문서의 다른 부분과 구별되어야 합니다.
>
> > 겹친 인용입니다.
> >
> > - 인용 안의 목록

## 표

| 왼쪽 정렬 | 가운데 정렬 | 오른쪽 정렬 |
|:----------|:-----------:|------------:|
| 문서      | 12          | 1,234       |
| 목차      | 3           | 56          |
| 편집기    | 108         | 7,890       |

넓은 표는 가로로 넘겨 볼 수 있어야 합니다.

| 항목 | 일월 | 이월 | 삼월 | 사월 | 오월 | 유월 | 칠월 | 팔월 | 구월 | 시월 | 십일월 | 십이월 | 합계 |
|------|-----:|-----:|-----:|-----:|-----:|-----:|-----:|-----:|-----:|-----:|-------:|-------:|-----:|
| 작성한 문서의 수 | 1,204 | 1,310 | 1,422 | 1,518 | 1,627 | 1,733 | 1,841 | 1,956 | 2,064 | 2,171 | 2,288 | 2,390 | 21,524 |
| 고친 문서의 수 | 304 | 310 | 322 | 318 | 327 | 333 | 341 | 356 | 364 | 371 | 388 | 390 | 4,124 |

## 코드

줄 안에서는 `npm run build` 처럼 씁니다.

```
언어를 정하지 않은 코드 상자
    들여쓰기를 그대로 둡니다.
```

긴 줄은 상자 안에서 가로로 넘깁니다.

```js
const message = '이 줄은 화면보다 길어서 코드 상자 안에서 가로로 넘겨야 끝까지 읽을 수 있습니다. 줄이 마음대로 바뀌면 안 됩니다. 문서의 폭은 그대로입니다.'
```

```diff
--- a/notes.md
+++ b/notes.md
@@ -1,3 +1,3 @@
 # 회의 기록
-지난주에 정한 내용
+이번 주에 정한 내용
```

```js
import { readFile } from 'node:fs/promises'

/** @param {string} path 문서 경로 */
export async function load(path, retries = 3) {
  // 빈 문서도 문서입니다.
  const text = await readFile(path, 'utf8')
  return { path, text, lines: text.split(/\r?\n/).length, ok: true, label: `${path}!` }
}
```

```python
from dataclasses import dataclass

@dataclass
class Document:
    """문서 하나."""
    path: str
    lines: int = 0

    def is_empty(self) -> bool:
        return self.lines == 0 and len(self.path) > 0  # 주석
```

```json
{ "name": "readpad", "version": "0.1.0", "private": true, "count": 12, "none": null }
```

```html
<!DOCTYPE html>
<a class="doc" href="notes.md" data-id="3">문서 &amp; 링크</a> <!-- 주석 -->
```

```css
/* 문서의 폭 */
article.markdown-body > #title[data-id]:hover {
  max-width: 776px;
  color: var(--ink) !important;
}
@media (max-width: 720px) { p::after { content: "끝"; } }
```

```bash
for file in "$HOME"/*.md; do echo "${file}"; done  # 주석
```

```markdown
# 제목
- **굵게**, *기울임*, `코드`
> 인용 [링크](https://example.com)
```

## 그림

그림은 문서 폭을 넘지 않습니다.

![넓은 그림](../../brand/readpad-board.png)

<p align="center"><img src="../../brand/logo/png/readpad-symbol.png" width="160" alt="폭만 정한 그림"></p>

높이만 정한 그림은 <img src="../../brand/icon/app-1024.png" height="20" alt="높이만 정한 그림"> 글 사이에 놓입니다.

<p align="right"><img src="../../brand/logo/png/readpad-symbol.png" width="96" height="96" alt="폭과 높이를 정한 그림"></p>

## HTML 요소

<details>
<summary>접어 둔 내용</summary>

펼치면 보이는 문단입니다.

</details>

<details open>
<summary>펼쳐 둔 내용</summary>

- 안에 있는 목록

</details>

저장은 <kbd>Ctrl</kbd>+<kbd>S</kbd>, 면적은 m<sup>2</sup>, 물은 H<sub>2</sub>O입니다. <mark>표시한 글</mark>, <ins>더한 글</ins>, <del>지운 글</del>, <small>작은 글</small>도 있습니다.

<dl>
  <dt>뷰어 모드</dt>
  <dd>문서를 읽는 화면입니다.</dd>
  <dt>편집 모드</dt>
  <dd>원문과 문서를 나란히 봅니다.</dd>
</dl>

<figure>
  <img src="../../brand/logo/png/readpad-symbol.png" width="96" alt="설명이 붙은 그림">
  <figcaption>그림에 붙은 설명입니다.</figcaption>
</figure>

<table align="center">
  <tr><th>표 안의 표</th><td><table><tr><td>안쪽 1</td><td>안쪽 2</td></tr></table></td></tr>
  <tr bgcolor="#fff4d6"><th>칠한 줄</th><td>어두운 화면에서도 읽힙니다. <a href="other.md">링크</a></td></tr>
</table>

<details open>
<summary><h3>제목이 든 접는 글</h3></summary>
<ruby>漢字<rt>한자</rt></ruby>, <abbr title="HyperText Markup Language">HTML</abbr>, <samp>출력한 글</samp>, <var>변수</var>
</details>

긴 주소도 줄을 바꿉니다: https://example.com/abcdefghijklmnopqrstuvwxyz/abcdefghijklmnopqrstuvwxyz/abcdefghijklmnopqrstuvwxyz/abcdefghijklmnopqrstuvwxyz

각주가 붙은 글입니다.<sup><a href="#fn1" data-footnote-ref>1</a></sup>

<section class="footnotes"><ol><li id="fn1">각주의 내용입니다.</li></ol></section>

마지막 문단입니다. 여기까지 보이면 문서 전체를 본 것입니다.
