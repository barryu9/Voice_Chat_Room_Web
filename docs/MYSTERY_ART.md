# 插画局部蒙版与空位图集

本页包含两部剧本的调查点变化，适合剧本作者和美术查看。

## 创作和交接

作者可以只交文字。开始制作前，请说明每项必要素材怎么生成、用在哪里、调查前后哪些地方变、哪些地方不许变、用什么办法检查。可直接参考[创作规范](../tools/mystery-audit/standard.md)、[空白模板](../tools/mystery-audit/template.md)、[纯文字示例](../tools/mystery-audit/example.md)和[交稿自查表](../tools/mystery-audit/review.md)。下面的文件名和坐标供制作人员使用。

在项目根目录运行 `npm run export:mystery` 会重新生成两个独立压缩包。需要项目各端依赖、前端开发证书和本地 Chromium 浏览器。Windows 自带的 tar 可以打包，其他平台需要 zip 和 unzip。

- 给创作者发 `mystery-author-kit.zip`。包里只有创作资料和校验清单。示例涉及个别现有线索。
- 给审计人员发 `mystery-audit.zip`。含两部剧本的完整剧透和原始美术。请完整解压后打开 `art.html` 对照画面，或从 `full.md` 的链接进入具体条目。

画册通过本地开发入口渲染。每项调查取自一条实际回放路线，原件与合成图分开保存。需要复查操作顺序、还原、掉线、触屏手势或其他人数时，另在对局中走一遍。更新画面时同步核对 [descriptions.mjs](../tools/mystery-audit/descriptions.mjs) 和 [personal.mjs](../tools/mystery-audit/personal.mjs) 中的文字。

## 每个场景准备两张图

1. 在 `frontend/src/components/games/assets/` 放入同镜位的 `inspect-房间名.webp` 和 `inspect-房间名-open.webp`。第一张是原样，第二张集中绘制所有调查后的变化。避开不同物件的重叠区域，留出能柔和过渡的边缘。
2. 在 [inspection.ts](../frontend/src/components/games/mystery/inspection.ts) 按地点和幕号填写 `patch`。四个数依次为中心横坐标、中心纵坐标、横向半径、纵向半径，均为整幅画的百分比。旧机关的区域不随新幕重新取证。
3. [Perspective.tsx](../frontend/src/components/games/mystery/Perspective.tsx) 接收服务端 `scenery`，把各处椭圆渐变叠成同一张 CSS 蒙版。比如铜锣和漆匣都翻开时会同时露出两块。把漆匣重新扣上后只撤下漆匣蒙版，铜锣保持翻开。近景、放大镜、全景和旁观共用这一层。
4. 优先让调查后图直接表现最终状态。若一个点必须依次显示闭合、打开有物、取走后空位三种状态，只为最后一步补局部图块。取走后恰好回到原画的物件可直接撤下局部蒙版。

## 两部剧本共用的局部图块

[inspect-cutouts.webp](../frontend/src/components/games/assets/inspect-cutouts.webp) 采用 4 列 4 行，从 0 起按行编号。每格 448 × 384 像素。图集只包含下表所列区域，格子按各自的椭圆边界缩放，显示时由 `clearedTiles` 还原到原画比例。所有蒙版的边缘都在画幅内。旧图块在画幅外的留白由 `gutters` 单独处理，避免重新缩放时拉长木纹。新增区域要检查与其他调查点同时显示的效果。

| 格 | 来源场景 | 地点和幕号 | 中心与半径 (%) |
| --- | --- | --- | --- |
| 0 | foyer | `clock:1` | 40.5 / 82.5 / 14 / 17.5 |
| 1 | hall | `screen:3` | 52 / 88 / 22 / 12 |
| 2 | hall | `tray:3` | 82.5 / 84 / 17.5 / 15 |
| 3 | east | `cabinet:2` | 42 / 31 / 15 / 31 |
| 4 | east | `kitchen:3` | 34 / 65 / 9 / 10 |
| 5 | east | `drawer:3` | 56 / 71 / 14 / 12 |
| 6 | east | `laundry:2` | 83 / 78 / 9 / 9 |
| 7 | east | `cage` | 76 / 31 / 8 / 8 |
| 8 | west | `scroll:2` | 45 / 86 / 10 / 11 |
| 9 | west | `wardrobe:3` | 78 / 27 / 11 / 27 |
| 10 | west | `pillow:2` | 18.5 / 38 / 14 / 11 |
| 11 | yard | `mud:3` | 48 / 82 / 9 / 12 |
| 12 | yard | `shed:3` | 90 / 72 / 6 / 6 |
| 13 | yard | `pit:1` | 80 / 91 / 10 / 9 |

## 局部动作和能拿走的物件

同一张图里，按实际发生的动作决定改哪里。以西厢为例，掀床幔只动床边布料，动刀只改刀盒里的刀刃。不能把掀床幔的蒙版借给相邻的刀盒。

| 调查状态 | 床幔 | 擦刀布 | 龙纹刀 |
| --- | --- | --- | --- |
| 还没调查，或中途退出 | 垂下 | 看不见 | 保持原样 |
| 掀起床幔 | 掖在褥子上 | 出现在床底木格 | 保持原样 |
| 有人收走了布 | 保持掀起 | 木格空着 | 保持原样 |
| 张金银正在验刃 | 沿用当前状态 | 沿用当前状态 | 露出一截刀刃，验完收回 |

- `scenery` 仅同步场景变化。角色的私人记录、谜题答案和背包内容不随图片发给旁人。跨幕复用调查点时，以动作发生的幕次选择图层。比如第二幕洗衣夹单的空位和第三幕盆沿的袖布可以同时显示。
- `loose` 放可以带走的物件，只在 `preview` 期间显示。`attached` 跟随现场痕迹，恢复时撤下。两者的五个定位参数依次是图上中心横纵坐标、宽高百分比和顺时针倾角。图层和点击区、放大镜都跟着场景镜头一起移动。
- 工具尚未到手时，只有可以先挪动的外层物件才启用 `previewBeforeTools`。移开枕头能看见上锁的木匣，拿到半印之前仍然不能取出里面的契纸。
- [inspect-bed-fold.webp](../frontend/src/components/games/assets/inspect-bed-fold.webp) 来自西厢原画的局部重绘。原画尺寸 1672 × 941，截取区域左上角为 (0, 216)，宽 544，高 400。沿褥子和刀盒边缘裁切，保留枕匣的独立状态。
- [供桌局部](../frontend/src/components/games/assets/inspect-offerings.webp) 同时用于现场和背包。手绘小件来自[细节图集](../frontend/src/components/games/assets/inspect-details.webp)，表背、刻度和指针来自[钟表图集](../frontend/src/components/games/assets/inspect-clockwork.webp)。核对这些实物时要把底图、局部和最后显示的图标放在一起看，避免重复绘制或留下原物的影子。
- 场景道具用正方形图格，在 `loose` 和 `attached` 里只指定占整幅插画宽度的百分比，按原图等比显示。最后一个可选参数 `depth` 控制平放物件因透视而缩短的高度。取物和角色专属操作的点击范围在 `inspection.ts` 里单独设置。导出前检查各格的透明通道，放大看一遍支点、遮挡和比例。
- [inspect-props.webp](../frontend/src/components/games/assets/inspect-props.webp) 是四行四列的透明图集，按行从零编号。柜门上的簪子、门柱里的断尖（第 2 格）、抽屉里缺尖的匕身（第 3 格）、票窗的票根、设备台的两种带子分别有独立图层。
- [inspect-wristwatch.webp](../frontend/src/components/games/assets/inspect-wristwatch.webp) 保留了断口和白线。前厅里用空位图块遮住原画上带扣的完整手表。翻表前只显示表背，翻过来后用 [Timepieces.tsx](../frontend/src/components/games/mystery/Timepieces.tsx) 在场景和背包中画出同一对指针。表停在 21:10，墙上的挂钟对应 21:20 封场的镜头。
- [items-casework.webp](../frontend/src/components/games/assets/items-casework.webp) 有四行四列图标，由 [Items.tsx](../frontend/src/components/games/mystery/Items.tsx) 对应到证物和个人记录。场景小物件单独显示。顾伯拂掉铁盒上的灰，蜡封和盖子保持原状。思娘能看门环下的交班签，前门封纸不动。没有物证支持时，不显示比对结果。
- `detailMasks` 保存长竿、话筒以及私人调查用的独立蒙版。导出稿直接读取这些坐标。担保书使用单独的[医院长信封](../frontend/src/components/games/assets/item-hospital-letter.webp)，场景和背包共用同一个文件。桌面两张底图都不画信封，取走时撤掉信封图层，清理区一直覆盖到画面最下沿。
- 运行 `cmd /c "npm run export:mystery"` 可校验蒙版、点击范围、私人动作与公共动作是否重叠。`node tests/illustrations.browser.mjs --bounds` 检查井栏、即时照片、显影和担保书，附上 `--mobile` 可检查手机触控。`node tests/illustrations.browser.mjs --private` 快速验证同一处的独立调查。
- 跑 `node tests/illustrations.browser.mjs inn` 和 `node tests/illustrations.browser.mjs rain`，加上 `--mobile` 核对移动端。设置环境变量 `TABLE_SHOTS=1` 可以在 `local-audio-review/table-shots` 对照动作前、展开和收取后的截图。

<details>
<summary>局部图与透明素材的 ImageGen 提示词</summary>

### inspect-bed-fold.webp

```text
Precise local object edit for an existing illustrated point-and-click mystery game. Use the supplied 16:9 landscape room as the edit target. Keep the exact same full image composition, aspect ratio and camera, no crop, no zoom. Only change the red fabric hanging over the FRONT LOWER EDGE of the bed at LEFT just ABOVE and BEHIND the open sword case. It is the narrow horizontal strip from x=3% to 30%, y=44% to 59% of the image.
Show that a player has now lifted the low red bed curtain and tucked the red floral bed valance upward. Bunch up its red and gold hem into very visible raised folds, curling back on the mattress. Pull the low left red curtain with the gold tassel back toward the left edge a little. Expose an EMPTY DARK rectangular recess of the carved brown wooden bed with a horizontal dark wooden ledge where the red bedding used to hang down. This dark empty exposed space needs to be clearly visible across the bed directly above the sword case, centered at x=16%, y=52%. Empty wooden ledge, bare, no objects at all, a separate game sprite will sit here later. There is NO cloth rag, no clue, no person, no hand in the recess. The raised hem should cast convincing warm shadow on the wood. Match original detailed rich painterly style and warm lamplight.
Maintain exact placement of the golden red cylindrical pillow, tassels above the bed, open sword case in front of the bed with sheathed sword, stool, map on the table and ENTIRE rest of the image unchanged as the original. Do not change the height of the sword case or its angle. Do not add a different piece of furniture. Change only the hanging edge of the red bedcover and low curtain as described. No text or overlay.
```

### inspect-props.webp

```text
Original game art asset. A SQUARE 4 by 4 transparent sprite atlas of sixteen separate tiny, richly textured antique objects for a hand painted Chinese mystery room illustration. These are real objects to be overlaid onto tables, shelves and folded clothes. No border, no lettering or labels, no grid lines, no people, no background, no ground plane. Transparent pixels around every object. The four rows and four columns are equal cells, items centered at 12.5%, 37.5%, 62.5%, 87.5% of width and height. In every cell, center ONE object, maximize its size while keeping 13% transparent margin to all sides of the cell; every object is isolated. Rich hand painted naturalism, realistic proportions, sharp edges, warm orange lamplight from upper right, deep amber and bronze shadows, readable at small scale. Three-quarter view from slightly above. Fill the square, maintain precise spacing.
ROW ONE from left to right: 1. a WIDE bundle of crumpled folded light ivory linen rag lying flat with ONE dark streak of black oil and three specks of crumbled dark red sealing wax, 2. a slender long golden hairpin on a diagonal, tiny white plum blossom on top, 3. very short, separate, small silver jagged broken tip of a knife blade with half a plum blossom engraving, triangular shape, no handle, 4. a tiny cast golden bronze sparrow figurine standing on a flat metal base.
ROW TWO from left to right: 1. a SMALL ancient brass key hanging down from a short knotted red string, 2. a folded cream-colored brown paper receipt with a few faint illegible brush lines and a tiny red square stamp, lying flat, 3. a bent bamboo fishing hook tied with hemp twine, 4. a split half circular bronze seal next to a small open calligraphy scroll.
ROW THREE from left to right: 1. a steely iron mechanical skeleton key with a squared tip in profile, 2. a tiny portable photographic darkroom lamp with a red glass bulb and wire handle, 3. a 1990s black audio cassette tape with two visible white reels, 4. an old black VHS videocassette with yellowing blank label.
ROW FOUR from left to right: 1. one small torn off dusty pink paper cinema ticket with perforated edge and tiny star shaped punch hole, 2. an age yellowed small paper card pinned in place with a brass tack, fine sepia diagram of two buckles, 3. tiny indigo fabric scrap with two white stitches and one gold stitch with loose thread, 4. a small vintage off-white instant camera photograph with a very dark out of focus sepia interior shot, lying flat.
Final reminder, 16 icons, 4 x 4, perfectly even alignment, sharp clean transparent alpha, no backgrounds, no words, unframed.
```

### inspect-wristwatch.webp

```text
Create an original transparent-background game item sprite. Single object for a Chinese 1990s mystery adventure in the hand-painted, highly detailed, antique gouache realism style of a detective game, warm amber lamplight from upper left, warm golden rim light, very sharp edges, looks painted rather than 3D render. SQUARE 1:1 PNG transparent canvas. Straight overhead flat lay view, no perspective, absolutely VERTICAL watch, the dial is a perfect circle exactly centered at the center of the square. A damaged single inexpensive vintage men's round analog wristwatch with an old golden brass case with a tiny chip on the lower right bezel, small crown on right. The beige ivory dial is exposed with no glass, a thin dark outer ring, a very fine set of precise hour tick marks ONLY around its perimeter. Keep the ivory face EMPTY of clock hands, time, logos, text or numbers, just subtle warm aged mottling and the hour ticks at edges. There must be NO hands, NO numerals, NO crystals or cracks over this face, the game will add dynamic hands. It is a BROKEN watch. On the TOP side of the case only a little 12mm dark walnut brown leather strap stub attached at the lugs ends in a ragged ripped edge with two loose white sewing threads sticking out. At the bottom of the watch there is also just a SHORT worn stitched brown leather strap with a single strap hole and a torn edge. NO BUCKLE anywhere, the part with the buckle broke off and is MISSING. The case occupies about 60% of the image width and is centered. Both stubs extend to near top and bottom, equally, entire watch in bounds, not cropped. Only one sprite, crisp silhouette, no cast shadow, completely transparent background, no typography, no other objects.
```

</details>

## 美术来源与提示词

使用内置 ImageGen 在项目原画上制作局部空位素材。制作时从同一房间的素材中提取多个区域，打包为上面的单张 WebP。运行时无需载入这些中间图。

<details>
<summary>查看原画文件名与生成提示词</summary>

### inspect-foyer.webp

```text
Use case: precise-object-edit. Asset type: aligned change layer for the user's own investigation game. Input image 1 is the edit target, a widescreen illustrated rainy cinema foyer. ONLY REMOVE one object, the entire wristwatch with both halves of its leather band at the bottom center-left of the desk, including any strap right up to the bottom border and the watch shadow. Replace it with the same continuous empty reddish brown wooden tabletop, with a hint of rubbed dust where the watch rested. Preserve EVERYTHING else pixel-aligned including the envelope, key, wall clock, ticket rolls and perspective, dimensions, palette, lighting and fine painted detail, original 16:9 aspect ratio. Do not add any new objects, symbols, text, watermark or indicators.
```

### inspect-hall.webp

```text
Use case: precise-object-edit. Asset type: a pixel-aligned state variant of an investigation game scene. Input image 1 is the edit target. In the bottom center foreground, the beige letter is missing after it has been picked up. Remove only that single foreground envelope from the desk and replace it with the wood surface already present in this spot. A few tiny broken dark red wax seal fragments and a faint scuff on the otherwise empty wooden desktop mark where it was. In a second small area remove the developed photograph lying IN the red photographic bath in the bottom right corner. Show red liquid without paper or photo, keep the steel tongs intact. Preserve all other elements exactly including the metal box, white movie screen, slate, stairs, projector, roll of film and lighting, precise positions, palette and painterly texture. No other changes. Full 16:9 same composition, framing, no cropping or scaling. No added text or symbols.
```

### inspect-east-open.webp

```text
Use case: precise-object-edit. Asset type: aligned post-search state for the user's illustrated investigation game. Image 1 is the sole edit target. Only these small areas have changed since the search: (1) The glowing green jewel has been taken. Its small display stand is empty. No jewel, NO green glow at all, just dark natural wood behind the empty brass stand. Preserve the cabinet's open door exactly in place. (2) Remove the broken knife and blade from the foreground blue drawer; the extended drawer now contains only a slight imprint in the blue velvet, completely empty. (3) The pair of black shoes on the floor right beside the kitchen stove are gone, leaving only floorboards. (4) Remove the rolled note attached below the bird cage, leaving a little loose red tied string. (5) Remove the paper slip tucked into the wet white laundry at bottom right, only wet fabric folds remain. The cage, dove, gilded sword, scabbard, drawer, stove, laundry, lamp and open cupboard remain exactly where they are. Preserve EVERYTHING else exactly, pixel-aligned. Full identical 16:9 composition and camera position, lighting, brushwork, textures and color palette. No cropping, no other props or changes, no writing, indicators, symbols or watermarks.
```

### inspect-west-open.webp

```text
Use case: precise-object-edit. Asset type: aligned post-search state for the user's illustrated investigation game. Image 1 is the sole edit target. Only these small areas have changed since the search: (1) The old navy blue book in the upper right carved cupboard is gone, leaving the dark wooden shelf clearly empty; both carved doors stay in their current positions. (2) The letter on top of the foreground parchment map has been opened. Show the beige EMPTY envelope, its flap bent open with a broken dark red wax seal and a few tiny red chips near it. No letter inside. Preserve the bronze pendant, red cord, and the parchment map beneath it. (3) Open the tiny wicker box on the bed at left, show its dark empty interior, slightly lifted lid. Preserve EVERYTHING else exactly, pixel-aligned. Full identical 16:9 composition and camera position, lighting, brushwork, textures and color palette. No cropping, no other props or changes, no writing, indicators, symbols or watermarks.
```

### inspect-yard-open.webp

```text
Use case: precise-object-edit. Asset type: aligned post-search state for the user's illustrated investigation game. Image 1 is the sole edit target. Only these small areas have changed since the search: (1) At bottom center the nearest large shoeprint in the white lime trail is squashed and smeared into a shallow, smudged, shapeless muddy oval with a little brown clay residue and no tread pattern. Keep the other distant prints intact. (2) Take away the blue rag at lower right from the drain, leaving only two short indigo threads caught on the same bronze grate, the rest of the drain completely clear. (3) Remove the little rounded lump of brown clay beside the pot under the firewood on the far right, leaving only the same wet paving stones with a slight brown smear. The well, pail, wooden posts, rain and architecture stay fixed. Preserve EVERYTHING else exactly, pixel-aligned. Full identical 16:9 composition and camera position, lighting, brushwork, textures and color palette. No cropping, no other props or changes, no writing, indicators, symbols or watermarks.
```

</details>

## 遗体查看近景

两张独立的近景由内置图像生成工具制作，输出 WebP。场景保留原来的全景和局部蒙版。观察期间只改变取景和灯光提示，原物保持原位。同一张近景也供背包裁切图标。放大后可见的造型辅助辨认，暗纹、字迹、时间依据均在玩家亲手查看后用文字给出，不需要从低分辨率图片辨认小字。

### inspect-mengBody.webp

三幕分别查看手中布头、腰袋内衬、衣襟裂口。

```text
Use case: narrative game illustration. Create a single richly hand-painted landscape 16:9 cinematic illustration for a Chinese interactive historical mystery game. This is a respectful NON-GRAPHIC investigation of a fully clothed fictional adult after the scene has been secured. Show no head or face in frame, no blood, no nudity, no visible injuries, absolutely no gore, no violence taking place. An intimate overhead natural perspective. No other people, no UI, no labels or lettering or frames. Clear, detailed ink contours, realistic anatomy, sharp material textures, atmospheric color and luminous painterly chiaroscuro with realistic perspective, high-end Chinese graphic adventure art for finding tiny evidence with a magnifying glass. Song dynasty Chinese inn with old brown rain-wet wooden threshold at night, the floor beneath the overhang dry. A deceased innkeeper in an elegant umber brown cross-collar brocade robe lies motionless, upper body cropped above the shoulders at the right edge. A warm paper lantern casts low side light on the folds of his dark brown robe, cool rain reflections from the top left. His most important details: in the left third near the foreground his one naturally curled limp hand clutching a tiny torn SCRAP OF DARK INDIGO BLUE COTTON, the blue scrap protrudes between his fingers, sharply frayed edge. Center of the composition, an OPEN SMALL EMPTY DRAWCORD POUCH made of brown fabric with faded plum lining on his gold-trimmed cloth sash, attached to the belt. On the right side the lapel of his brown silk outer robe has a short narrow cut deep in the fold continuing into a shallow wider tear only on its surface. Only clothing underneath. Realistic wrapped, layered garments. A few shattered blue and white ceramic cup shards near the threshold and a tiny oil drop. No other objects, no gems, no weapon. The three points of interest should be well separated and well lit.
```

### inspect-songBody.webp

三幕分别查看手边断带、西装袖口、翻领和衬衫扣。

```text
Use case: narrative game illustration. Create a single richly hand-painted landscape 16:9 cinematic illustration for a Chinese interactive historical mystery game. This is a respectful NON-GRAPHIC investigation of a fully clothed fictional adult after the scene has been secured. Show no head or face in frame, no blood, no nudity, no visible injuries, absolutely no gore, no violence taking place. An intimate overhead natural perspective. No other people, no UI, no labels or lettering or frames. Clear, detailed ink contours, realistic anatomy, sharp material textures, atmospheric color and luminous painterly chiaroscuro with realistic perspective, high-end Chinese graphic adventure art for finding tiny evidence with a magnifying glass. Chinese coastal town, old 1990s art deco cinema. A motionless male cinema manager in a dark navy formal wool suit with white shirt and maroon tie lies on a cream square tiled aisle at the foot of the upper balcony beside worn wine-red velvet movie seats. No wounds at all. Crop the head OUT of frame past the right edge. His one relaxed bare hand in the lower left quadrant resting naturally palm down on the floor. His exposed wrist shows a faint lighter strip of skin where a watch was worn, one small piece of brown leather watch strap and glinting watch glass beside it on a chipped pale tile, NO watch. Middle of composition: a plain dark suit jacket chest lapel has a small pin badge in brass shaped like the magnolia logo of an old cinema and a few tiny metallic threads caught in the lapel seam, faint streak of green paint on the tweed fabric of his bent sleeve. Right third: visible layers of a white shirt and navy wool jacket with two deep parallel stress creases across the shoulder, one loosened button hanging by a thread. Period movie house illuminated by the golden light of work lamps, muted scarlet upholstery in the background and cold blue light from the screen. Clear, uncluttered. No phones, no lettering, no digits, no pocket watch.
```
