# 插画局部蒙版与空位图集

本页包含两部剧本的调查点变化，适合剧本作者和美术查看。

## 每个场景准备两张图

1. 在 `frontend/src/components/games/assets/` 放入同镜位的 `inspect-房间名.webp` 和 `inspect-房间名-open.webp`。第一张是原样，第二张集中绘制所有调查后的变化。避开不同物件的重叠区域，留出能柔和过渡的边缘。
2. 在 [inspection.ts](../frontend/src/components/games/mystery/inspection.ts) 按地点和幕号填写 `patch`。四个数依次为中心横坐标、中心纵坐标、横向半径、纵向半径，均为整幅画的百分比。旧机关的区域不随新幕重新取证。
3. [Perspective.tsx](../frontend/src/components/games/mystery/Perspective.tsx) 接收服务端 `scenery`，把各处椭圆渐变叠成同一张 CSS 蒙版。比如铜锣和漆匣都翻开时会同时露出两块。把漆匣重新扣上后只撤下漆匣蒙版，铜锣保持翻开。近景、放大镜、全景和旁观共用这一层。
4. 优先让调查后图直接表现最终状态。若一个点必须依次显示闭合、打开有物、取走后空位三种状态，只为最后一步补局部图块。取走后恰好回到原画的物件可直接撤下局部蒙版。

## 两部剧本共用的局部图块

[inspect-cutouts.webp](../frontend/src/components/games/assets/inspect-cutouts.webp) 采用 4 列 4 行，从 0 起按行编号。每格 448 × 384 像素。图集只包含下表所列区域，格子按各自的椭圆边界缩放，显示时由 `clearedTiles` 还原到原画比例。超出画幅的部分保持原坐标并由场景边界裁切。新增区域要检查与其他调查点同时显示的效果。

| 格 | 来源场景 | 地点和幕号 | 中心与半径 (%) |
| --- | --- | --- | --- |
| 0 | foyer | `clock:1` | 40.5 / 89 / 14 / 24 |
| 1 | hall | `screen:3` | 52 / 92 / 18 / 14.5 |
| 2 | hall | `tray:3` | 84 / 84 / 19 / 15 |
| 3 | east | `cabinet:2` | 42 / 29 / 15 / 33 |
| 4 | east | `kitchen:3` | 34 / 65 / 9 / 10 |
| 5 | east | `drawer:3` | 56 / 71 / 14 / 12 |
| 6 | east | `laundry:2` | 83 / 78 / 9 / 9 |
| 7 | east | `cage` | 76 / 31 / 8 / 8 |
| 8 | west | `scroll:2` | 45 / 86 / 10 / 11 |
| 9 | west | `wardrobe:3` | 78 / 25 / 11 / 29 |
| 10 | west | `pillow:2` | 18.5 / 38 / 14 / 11 |
| 11 | yard | `mud:3` | 48 / 82 / 9 / 12 |
| 12 | yard | `shed:3` | 90 / 72 / 6 / 6 |
| 13 | yard | `pit:1` | 80 / 92 / 10 / 10 |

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
