# Smart Cart エネルギー実験

PASCO Smart Cart を使う、物理基礎「力学的エネルギー」の実験（No.1〜4）の測定ページ（試作）。

- `index.html`：測定（試作）。本物の Smart Cart に Web Bluetooth でつなぐ（`cart.js`）。iPad・iPhone は Bluefy、パソコン・Chromebook は Chrome か Edge で開く
- `index.html?no=1` 〜 `?no=5`：授業回ごとのリンク。クラス・出席番号・班と機器の番号を入れる画面から始まり、つながるとその回の測定画面へ進む
- `index.html?demo`：同じ画面を見本データで動かす（カートがないときの説明用）
- `yobi.html`：予備実験（教員用）。No.1・3／No.2／No.4 は Smart Cart、No.5 は無線温度センサー PS-3201（`temp.js`）。条件を入れると理論値が出て、測ると理論値とのずれ（%）と、回ごとの平均・ばらつきが出る。「見本データで 1 回」でカートなしでも試せる
- `lab.html`：半オンライン実験（画面の実験台で装置を組んで測る。シミュレーション）
- `lab.html?teacher`：先生用（「装置を組む」で一度に組める）

データは端末の中だけに保存し、外へは送りません。
- `index.html` の No.5：無線温度センサー PS-3201（`temp.js`・`heat5.js`）。計算は教員用と共通の `heatcalc.js`
