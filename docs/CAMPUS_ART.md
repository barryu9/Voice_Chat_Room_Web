# 《校园七大不可思议》美术制作记录

> 含证物和场景变化。供制作者和审稿人使用。

本案使用内置 ImageGen 绘制 15 张图集或画面，项目保留 WebP 交付版。本轮根据第三方 v4 审计重绘其中 14 张，保留独立手机图标。下方记录实际提示和参考图来源。提示中的方位为绘制目标，最终位置以游戏代码和合成图为准。相同提示重新生成的构图会有变化，替换前请用游戏的实际蒙版叠回原机位核对。

- [像素地图](../frontend/src/components/games/mystery/campusPixels.ts)按服务端地砖绘制，[四向小人](../frontend/src/components/games/mystery/sprites.ts)使用独立正侧背面细节。演出图按两行两列切换，五人立绘共用一排，头像取上半幅。
- [调查画面](../frontend/src/components/games/mystery/Perspective.tsx)使用底图、留痕图和搜查图。井沿、假人、巡逻本、急救箱和柜门按直边裁切。表盘和纸片分开显露，其他玩家不能通过搜查预览读到数字。隔间和水箱共用一扇门，铝箔和纸角各有自己的蒙版。背包图标不叠加在现场。
- [点击区](../frontend/src/components/games/mystery/inspection.ts)以画幅百分比定义。门厅和担架使用宽幅，高区和校园使用 3∶2。分别核对放大后、全景、调查前、已展开、已取走和已复原。
- [背包](../frontend/src/components/games/mystery/Items.tsx)的主图集按六列四行排，前 22 格对应主调查。个人行动按五列四行排。王勉的“核时”单用手机图标。重要时间和货号直接画进材质，正文也有同样信息。
- 原创配乐和短音效由 Sound 生成。[背景音乐](../frontend/public/sounds/mystery-campus.mp3)与 [五种操作和转场音效](../frontend/public/sounds/)分别调用，静音时仍可从文字取得所有信息。音效前缀为 `case-campus-`。
- 在项目根目录执行 `npm run export:mystery` 生成离线审计画册。执行 `npm run test:campus` 验证五端真实操作。设置 `TABLE_SHOTS=1` 会在本机 `local-audio-review/table-shots/` 留存截图，文件名以 `campus-` 开头。

## 夜间校园底图

[inspect-campusGround.webp](../frontend/src/components/games/assets/inspect-campusGround.webp) · 参考审计前的同名底稿

```text
Edit this painted night-time game background. Image 1 is edit target. Preserve every camera, object placement, 1536 × 1024 3:2 format and exact six equal square edge-to-edge tiles (3 columns × 2 rows). Remove ALL white grid lines and borders. Panels touch with absolutely no gaps. Same attractive detailed mysterious hand-painted adventure game artwork in desaturated blue and amber. Only edit these details:
Top left dry earth forest path: remove all footprints, keep the tree hole on left. Top middle old headmaster bust: change inscription to only "首任校长". Matte dry paving. Top right brick well: REMOVE WHITE SCRATCH and leave rim clean. Keep large rock beside well. Bottom left: entirely conceal hidden hole under an uninterrupted dense blanket of flat dry autumn leaves and interlocking sticks. No black opening no rope no white objects whatsoever. Bottom middle security booth: replace open notebook with CLOSED brown leather guard's logbook on the LEFT of wooden sill. Clear embossed title "巡逻记录" only. Closed metal first aid kit remains on the RIGHT. Only the booth has a warm lamp. Bottom right stone steps: same bare dusty stone with a distinct joint on upper tread under shrub at right and weeds on left. No objects here yet. Dim cool dry night, no wet gloss, no puddles. Keep all reference proportions.
```

## 井沿、门卫和树林留痕

[inspect-campusGround-open.webp](../frontend/src/components/games/assets/inspect-campusGround-open.webp) · 参考本次绘制的 inspect-campusGround.webp

```text
Edit target: input image 1. Hand-painted adventure game AFTER state. Keep EXACT 1536 × 1024 layout, lighting, 6 square tiles (3 columns by 2 rows), no borders. Stay registered as precisely as possible and make only localized changes.
Upper left tile: on the dry path paint two staggered trails of deep masculine sneaker prints receding to upper right with long running strides, toes pointing away, one runner well ahead of the other, some stomped-down grass on RIGHT. Upper middle untouched. Upper right stone well: move the boulder up slightly, flatten grass and expose a pale streak of scraped moss on the FRONT rim of well leading inward.
Bottom LEFT: sweep away most leaves, reveal a deep human-sized PIT. Lying curled on its side inside is clearly an adult-sized PLASTIC shop mannequin with LONG BLACK WIG, flowing WHITE SUMMER DRESS, plastic jointed arms, shiny blank plastic mask-like featureless face, and a length of heavy coiled hemp rope alongside it. Inanimate costume prop, eerie and obvious. No doll or bundle.
Bottom center guard booth: OPEN the brown logbook and let it fill the left half of wooden counter with an old cream page. Show only these legible handwritten entries "七月十五" newline "23:00 锁门" newline "23:52 敲窗三下" newline "00:00 拦下五人". Leave a smudge of mossy green dirt on lower window sill directly behind the book. At RIGHT of same counter metal first aid kit fully OPEN lid vertical, swabs and test strips inside. Objects do not touch, small gap between. Bottom right keep steps EXACTLY unchanged. Preserve all other details of the image.
```

## 夜间校园搜查

[inspect-campusGround-search.webp](../frontend/src/components/games/assets/inspect-campusGround-search.webp) · 参考本次绘制的 inspect-campusGround.webp

```text
Edit only bottom RIGHT tile on image 1, no resizing, unchanged 1536x1024 3x2 full atlas. Keep every background including stone steps, corners and foliage positions EXACT. You are placing two key clues in different spots on these steps in the bottom right square. Clearly readable. 1) At x 1185 y 805, on the LOWER LEFT step by dry grass, just ONE lost black sports DIGITAL wristwatch with cracked glass showing clearly backlit pale green digital seven segment numbers "23:34". Two separate ends of broken black strap visibly splayed, buckle undone. Tiny dusting of white on edge. Realistic size 135px wide overall. 2) At x 1410 y 650 TOP RIGHT, at the crack of upper stone step show a small sprinkling of fine white chalky powder. On the nearby right shrub twig hanging above this powder a torn HALF of a KRAFT BROWN PAPER RECEIPT visibly caught on the twig. On its tan surface clearly legible bold handwritten dark ink text "A-09…" and ragged torn edge at right. Label about 130px wide. No other modifications whatsoever. Neither clue may touch the other. Match art style and light direction, soft contact shadows to ground every item. No overlays or boxes.
```

## 门厅底图

[inspect-campusEntry.webp](../frontend/src/components/games/assets/inspect-campusEntry.webp) · 参考审计前的同名底稿

```text
Use image 1 as the edit target: improve an intricately detailed hand-painted Chinese college mystery game prop scene, 16:9 landscape. Exactly the same six views, in the same proportion, exactly three equal columns and two equal rows with NO borders and no gaps. Night, cold moonlight and off-camera flashlight illumination gently picking out tactile details. All electric ceiling and wall lights are unlit, no glowing lights in building, no wet reflections, dry floor, NO DISKS OF THE MOON in any pane, just deep blue tree silhouettes.
Top centre FOUR SHUT green vintage iron locker doors side by side, from left to right put one enamel number plate "1" "2" "3" "4" on each door, at the top. Each left-edge vertical handle, hinges on right. Only door 4 has a brass rectangular mechanical padlock with THREE numeric wheels, viewed close enough to see three small dials, and a tiny sketch of a Beethoven bust on the door just above the lock. No combination shown elsewhere. Top right large cork notice board: REPLACE all photos with TWO important big pinned cream papers. LEFT pale paper has a sketched bird's eye campus map, paths, arrow routes and the exact title "校园路线" with short text "旧楼到枯井 5分钟" and "旧楼到树林 5分钟". RIGHT beige leaflet flat pinned with LARGE clean correct simplified Chinese title "七大不可思议", and exactly 7 numbered lines in a neat column "① 西楼梯" "② 生物室" "③ 音乐室" "④ 东头厕所" "⑤ 小树林" "⑥ 枯井" "⑦ 校长像". No other words, no ornate calligraphy. Bottom right toilets: CLOSE EVERY stall door including the last far right green stall door so no toilet or water tank can be seen. Keep entrance doors, staircase, handrails, architecture otherwise as-is. No actors, no labels outside the props.
```

## 铁柜与隔间留痕

[inspect-campusEntry-open.webp](../frontend/src/components/games/assets/inspect-campusEntry-open.webp) · 参考本次绘制的 inspect-campusEntry.webp

```text
Image 1 is target for a registered localized edit, a mystery game layer. Keep the same entire 16:9 3x2 atlas, pixel-identical alignment, same framing, dark color, illumination and geometry. Change only three doors. Zoom and aspect ratio MUST stay EXACTLY the same.
1. Top middle in row of FOUR lockers, open the far LEFT compartment 1 to reveal an unmarked beige canvas art student's bag at the bottom of the cubby with its front/side pocket hanging slightly open EMPTY, NO PAPER. Keep right-hinged door open directly towards us viewed very edge-on, like a slim line of green metal to right of the compartment. No flaps extending into other cells.
2. Same row on the far RIGHT, number 4 door with padlock now fully open. Same construction as 1, right hinges agape edge-on towards viewer. Just dark EMPTY metal shelves inside, NO paper. Middle doors 2,3 untouched. Keep cabinet entirely within its exact original boundaries.
3. In lower right tile open only last toilet stall at far right, door swings in on left hinge, to reveal old ceramic flush tank high up at about 63 percent height of full sheet and a toilet in that cubicle. Neutral gray tiled walls, empty floor.
Other panels unchanged. Keep exact same seven legend poster text. No people, light streaks or extra objects.
```

## 门厅搜查

[inspect-campusEntry-search.webp](../frontend/src/components/games/assets/inspect-campusEntry-search.webp) · 参考本次绘制的 inspect-campusEntry-open.webp

```text
Locked-camera object edit. Keep exact 16:9 layout and all painted textures of the entire artwork, no change in camera angle, light or object placements. Three small additions ONLY.
1. Top row of shelves, open cubby at LEFT with beige cloth bag: insert ONE folded white official-looking piece of paper, unmarked, sticking distinctly out from the bag's open SIDE zip pocket.
2. Bottom right open toilet stall: tuck a clearly visible torn off-white piece of printed instruction paper, no visible words, sticking out from the upper RIGHT EDGE of the wall mounted flush tank. Size about two thirds of the width of tank, cream against dark wall.
3. In same stall ON THE FLOOR just outside the stall's threshold by the door in the foreground: a SINGLE small wrinkled silver foil circular seal with soft pink glints, diameter about 4 floor tiles maximum. Put it at 92% of full width, 94% of height. Add a tiny smear of barely shimmering pink dust on inside edge of the open door. Everything else pixel identical. Keep the complete 3 by 2 grid without lines.
```

## 高区底图

[inspect-campusUpper.webp](../frontend/src/components/games/assets/inspect-campusUpper.webp) · 参考审计前的同名底稿

```text
Edit supplied image, an adventure game's hand-painted background. Match EXACT six tiles, preserve the positions, scales, tactile painted realism, all other details and 1536 × 1024 3:2 aspect. Six square tiles in 3 columns and 2 rows, edge to edge with absolutely NO dividing lines, remove white borders. Keep all lamps in empty building OFF. Deep blue ambient moonlit corridor. Dim window light or soft cone of offscreen flashlight on all details so clearly readable. No wet floor or glowing building in background. Top left leave sink and torch alone, except small black battery cap lying beside flashlight. Top centre dark corridor. Top right laboratory worktable: the safe on left of desk has 4 zero digit dials, immediately beside safe on desk, a rectangular laminated ivory index card facing us and propped up under glass with simple large black Chinese printed lines "分类码" "液体 1　粉末 2" "无 0　有 1" "提前几分钟" (NO other writing). Behind it only the right half of glass chemistry cupboard is behind a closed sliding smoked glass panel, handle at right and a runner track. Preserve bins drawer and test tube rack. Bottom left Beethoven sculpture: REMOVE envelope completely, just blank stone pedestal. Bottom center keep bottle on sill outside dark building. Bottom right old sheet music stack on stand with music staff, no writing. No people or decorative borders.
```

## 水槽、实验台和音乐室留痕

[inspect-campusUpper-open.webp](../frontend/src/components/games/assets/inspect-campusUpper-open.webp) · 参考本次绘制的 inspect-campusUpper.webp

```text
Edit image 1 precisely as the revealed art layer of a hidden object adventure game. Preserve its WHOLE 1536x1024 3x2 painted scene grid with no dividers, exactly the original framing alignment color size and surroundings. Do not alter layout. Local changes:
- top LEFT, drain screen loose with a small ragged piece of clear plastic containing dark red stage syrup protruding.
- top RIGHT experiment table: small four-wheel safe on left has opened a crack to reveal paper files. Lean a lab test result card ON TOP of the code card, creamy card with TWO LARGE EQUAL PURPLE round color dots side by side absolutely visible. Separate from upper sliding-glass cabinet! Slide the smoked glass door to the left (do NOT swing out), so the upper RIGHT shelf reveals an open dark vacant section with a few brown bottles moved left. Keep the rightmost test tube rack in place. A white crumpled cloth with a blue stitched hem and torn tan slip with "C-0725" emerging from bin below desk.
- bottom LEFT, small square yellow post-it unfolded against base of Beethoven with simple neat modern Chinese pen note "从低到高" in dark ink.
- bottom middle, rotate water bottle on sill so cap points right.
- bottom right, top sheet music turned up, clear plastic pipette and kraft slip "B-0412" visible lying on rest.
Keep all other textures, angles and tones, no added frames, no other text.
```

## 高区搜查

[inspect-campusUpper-search.webp](../frontend/src/components/games/assets/inspect-campusUpper-search.webp) · 参考本次绘制的 inspect-campusUpper-open.webp

```text
Image 1 target: registered art edit for a game, preserve entire image, exact 3:2 aspect ratio, six square panels and positions. Change ONLY the vacant dark slot on the far upper RIGHT of the entire image, in the laboratory sliding glass cabinet with glass already slid left: in that empty shelf add a small open ivory white portable plastic test kit case holding four tiny upright clear glass vials. Center the kit at 94% x, 9% y of the whole image. It rests squarely on that shelf, inside the compartment. Keep cupboard sliding door fully open and leave test tubes on the countertop at the far right, mortar, card and safe in their exact places unchanged. No words. Do not change colors camera lighting or layout.
```

## 担架近景

[inspect-cpBody.webp](../frontend/src/components/games/assets/inspect-cpBody.webp) · 参考审计前的同名底稿

```text
Match this fictional non-photorealistic painted visual novel mystery scene 16:9 exactly. Adult Chinese man on a canvas stretcher at night, non-graphic. Preserve his identity clothing hair, pose, scale, masonry, visible fingers at lower left and white sheet. Change the sleeping expression to an unmistakably eerie, unnaturally stiff UPWARD crooked grin, pinched lifted violet-tinged mouth corners, eyes closed. Cold slightly ashen blue-gray complexion instead of warm peach. Cool silver moonlight and a soft white flashlight catch the following 3 clues: fine but CLEARLY VISIBLE scattered chalk white powder dust clinging right under both nostrils and at the corner of his lips. Small pale scuff at the overturned collar near his neck mixed with dry green moss and grit. Several pinpoint pale pink glitter flecks catching light and a fine short pale beige thread held BETWEEN his fingers at the bottom left of image. Ensure these three clues are easy to discern when zooming. Fully clothed, no wounds or gore, no diagram labels.
```

## 五位角色立绘

[campus-cast.webp](../frontend/src/components/games/assets/campus-cast.webp) · 参考审计前的同名底稿

```text
Edit image 1 as a transparent PNG character sprite sheet, EXACT SAME very WIDE 2.6:1 canvas five centered half-length painted character portraits, each column exactly 20% canvas width with a clear thin margin between all silhouettes. Keep the first three adult male faces, hair, clothes and bags untouched. Character 4 only: replace the pink underlayer blouse with a white shirt under cream knitted cardigan, soft worried face, long wavy hair. Character 5 ONLY: A rather different young adult Chinese woman, from 2012. Poised, spirited and bold angular eyebrows, narrower alert confident eyes, a high black centered ponytail. FIX HER COAT tailored SYMMETRICAL fitted beige 2012 long-sleeved trench coat over a dark red blouse with two neat straight and evenly aligned columns of brown buttons. Sleeves must be plain long and straight, no flounces, flared shoulder pieces or short sleeves whatsoever. Keep background truly transparent, no shadows across cells. Keep all 5 shoulders separated, centered on x 10%, 30%, 50%, 70%, 90%. Delicate painterly brushwork, keep original hand-painted style, no labels.
```

## 演出四景

[campus-stage.webp](../frontend/src/components/games/assets/campus-stage.webp) · 参考审计前的同名底稿

```text
Painted Chinese adventure game environment art. Match image 1 EXACT 16:9 canvas, grid of 4 equal 16:9 panels, 2 rows and 2 columns flush together, no lines or outside borders. Make all ground DRY, matte, scattered crisp dry autumn leaves on DRY dusty pavement, no glistening or puddles. Keep same handsome dark cobalt night and gentle moonlight. Top left: the shuttered university building has NO electricity: every single window blacked out, no lights on at all, even the entrance is dark. Let cool moonlight define the building clearly. Top right: guardhouse alone is allowed a single warm window, other things unlit, same bust. Bottom left well: add one large irregular gray boulder as big as a small backpack resting on the dry grass right BESIDE the well on left near the flashlight beam. Bottom right corridor: no lights anywhere here except moonlight through windows. Dry dusty floor and all corridor and classroom bulbs are off. Keep the exact aspect ratio and compositions.
```

## 现场证物图集

[items-campus.webp](../frontend/src/components/games/assets/items-campus.webp) · 参考审计前的同名底稿

```text
Edit the painted inventory atlas. Same 1536x1024 composition 6 equal columns and 4 equal rows of isolated objects on transparent. Each prop only 75 percent of its own square cell, generous margin, NEVER touch another square. Same painterly realism. ONLY text explicitly requested as part of the surface materials. Exact order left to right:
row 1: dusty jacket. Cracked black digital sports WRISTWATCH with open buckle and clear digital LCD digits "23:34" on dark glass, white dust rim. Drain with red film. Open notebook with handwritten times "23:00" "23:52" "00:00". Rock. Map.
row 2: Mossy cloth. Modern folded yellow sticky note showing only a tiny pencil music note, no lettering. Plastic shop mannequin in a long WHITE DRESS with LONG BLACK WIG, slumped over with a loop of thick tan rope, head and shoulders crop. Two large sneaker prints staggered on a long diagonal in mud. Squashed water bottle. Foil seal.
row 3: Torn white paper with clock symbol and "10" only, NO dropper diagram. Lined order list with three handwritten rows "A-0938" "B-0412" "C-0725". Small compact black wallet well centered with ivory thread. Folded white handkerchief and tan receipt with dark bold ink "C-0725". Glass pipette and tan receipt "B-0412". Torn tan kraft paper with white dust and dark bold ink code "A-09…" on paper grain.
row 4: Open box of vials. Swabs and strips. Two purple dots on comparison card. Folded private lined memorandum with simple blue pen strokes, NO stamp, NO seals. Flashlight. Bust. NO fake writing. Keep wide margins especially between wallet and handkerchief.
```

## 个人行动图集

[items-campus-notes.webp](../frontend/src/components/games/assets/items-campus-notes.webp) · 参考审计前的同名底稿

```text
Edit this transparent painted Chinese detective game inventory atlas in exactly the same style, 5 equal columns × 4 equal rows, 5:4 aspect 1400x1120. Preserve composition. Transparent margins around each cell. No lettering anywhere, no fake words.
Row 1: Curled convenience store barcode receipt with simple lines. Next paper has a tiny ORANGE BASKETBALL top left and printed list of blank ruled lines, one highlighted with a red line through it. No running person. Same shoe, bottle and laboratory grid paper.
Row 2: Red medical cross on stuffed file pouch, same test tubes, replace stopwatch with old smartphone with flashlight symbol, same laminated checklist and mother-and-son photograph.
Row 3: Big rock with small inward pointing chalk arrow, transparent plastic ruler across a campus map, blue lined paper, neatly dogeared pale pink envelope one corner folded over, open powder compact.
Row 4: grass, Chinese drama club slip with blue two theatre masks symbol only (NO Greek columns no lettering), green diary, crushed grass in dry soil, last item MUST CHANGE to a delicate SMALL SHALLOW HALF of a rounded forefoot impression of a narrow woman's flat shoe fading into dusty soil, with fine parallel close tread lines. NO HEEL PRINT, no deep rugged male boot treads. Transparent background.
```

## 王勉的手机

[独立背包图标](../frontend/src/components/games/assets/item-campus-phone.webp)，保留透明背景。手机只能显示手电开启记录，不能单靠这一件道具证明持有人的位置。

> Create exactly one isolated game inventory object on a truly transparent background PNG. It is an inexpensive compact student smartphone in China in 2012 with a dark graphite black casing, silver chamfered rim slightly scratched, a single tactile oblong home key below the small screen, speaker slit at the top, no branding. Front three-quarter view almost face on, held vertically tilted clockwise by 12 degrees. The screen glows dim petrol blue with one clearly recognizable ivory flashlight pictogram in the middle and a few tiny battery bars along the top edge. No numbers, no text or logos of any kind. It is the user's phone in flashlight mode. One solid prop, no hands, no ground, no cast shadow, no halo. Entire silhouette within the frame with 9% clear margin on all sides. Delicately textured gouache, painterly semi-realistic painted prop in a moody East Asian mystery adventure game with warm tungsten gold highlights catching the right rim and desaturated slate cool fill. Should be very easy to read as a phone at 64px. Not photoreal or a vector. Square composition.
