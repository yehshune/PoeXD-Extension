// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  createResultTranslator,
  RESULT_MOD_ENGLISH_SUBTITLE_CLASS,
  type ResultTranslatorData,
} from '@/utils/market-result-translator';

const BASE_DATA: ResultTranslatorData = {
  modLines: {
    '3837707023': [['Minions have {0:+d}% to Chaos Resistance', '召喚物{0:+d}%混沌抗性']],
    '2639966148': [['Minions Revive {0:d}% faster', '召喚物的復甦速度加快{0:d}%']],
    '777777': [['Chaos Resistance', '混沌抗性']],
    '888888': [['Chaos\nHits ignore Resistance', '混沌命中無視抗性']],
    '999999': [
      [
        'Minions Revive {0:d}% faster\nMinions have {1:+d}% to Chaos Resistance',
        '召喚物的復甦速度加快{0:d}%\n召喚物{1:+d}%混沌抗性',
      ],
    ],
  },
  tradeStats: {
    en: {
      'skill.summon_skeleton_warrior': 'Grants Skill: Level # Skeletal Warrior Minion',
    },
    localized: {
      'skill.summon_skeleton_warrior': '賦予技能: 等級 # 骷髏戰士召喚物',
    },
  },
  items: {},
  labels: {
    'Energy Shield': '能量護盾',
    'Parried enemies take more damage.': '被招架的敵人承受更多傷害。',
  },
};

describe('createResultTranslator — PoE 2 stat keyword spans', () => {
  it('translates stats with adjacent <span class="keyword"> spans and Vue empty text anchors without trailing spaces', () => {
    document.body.innerHTML = `
      <div class="item-mod">
        <span data-field="stat.explicit.stat_3837707023" class="s lc"><span><span class="keyword" keyword="Minion">Minions</span> have +18% to <span class="keyword" keyword="Chaos">Chaos</span> <span class="keyword" keyword="Resistances">Resistance</span></span></span>
      </div>
      <div class="item-mod">
        <span data-field="stat.explicit.stat_2639966148" class="s lc"><span><span class="keyword" keyword="Minion">Minions</span> <span class="keyword" keyword="Reviving">Revive</span> 50% faster</span></span>
      </div>
    `;
    // 模擬 pathofexile2.com Vue 3 片段在前後插入的空文字錨點
    const chaosSpan = document.querySelector(
      '[data-field="stat.explicit.stat_3837707023"] > span',
    )!;
    const leadingAnchor = document.createTextNode('');
    chaosSpan.insertBefore(leadingAnchor, chaosSpan.firstChild);

    const translator = createResultTranslator(BASE_DATA, { resultBilingual: true });
    translator.translate(document.body);

    const chaosField = document.querySelector('[data-field="stat.explicit.stat_3837707023"]')!;
    const reviveField = document.querySelector('[data-field="stat.explicit.stat_2639966148"]')!;

    expect(chaosField.textContent).toBe('召喚物+18%混沌抗性');
    expect(reviveField.textContent).toBe('召喚物的復甦速度加快50%');
    expect(leadingAnchor.data).toBe('');
    // 譯文寫在 .keyword 外的純文字節點，所有 .keyword 皆為空，避免整行誤套底線與手形游標
    expect(Array.from(chaosField.querySelectorAll('.keyword')).map((el) => el.textContent)).toEqual(
      ['', '', ''],
    );
    expect(
      Array.from(reviveField.querySelectorAll('.keyword')).map((el) => el.textContent),
    ).toEqual(['', '']);

    const subtitles = Array.from(
      document.querySelectorAll(`.${RESULT_MOD_ENGLISH_SUBTITLE_CLASS}`),
    ).map((el) => el.textContent);
    expect(subtitles).toEqual([
      'Minions have +18% to Chaos Resistance',
      'Minions Revive 50% faster',
    ]);
  });

  it('translates multiline <br> stat mods containing adjacent <span class="keyword"> spans per line', () => {
    document.body.innerHTML = `
      <div class="item-mod">
        <span data-field="stat.explicit.stat_999999" class="s lc"><span><span class="keyword">Minions</span> <span class="keyword">Revive</span> 50% faster</span><br><span><span class="keyword">Minions</span> have +18% to <span class="keyword">Chaos</span> <span class="keyword">Resistance</span></span></span>
      </div>
    `;

    const translator = createResultTranslator(BASE_DATA);
    translator.translate(document.body);

    const field = document.querySelector('[data-field="stat.explicit.stat_999999"]')!;
    expect(field.querySelector('br')).not.toBeNull();
    const lines = Array.from(field.children)
      .filter((el) => el.tagName === 'SPAN')
      .map((el) => el.textContent);
    expect(lines).toEqual(['召喚物的復甦速度加快50%', '召喚物+18%混沌抗性']);
  });

  it('keeps spacing intact for Grants Skill stats with and without colon separators', () => {
    document.body.innerHTML = `
      <div class="item-property">
        <span id="colon" data-field="stat.skill.summon_skeleton_warrior" class="s lc"><span>Grants Skill</span>: <span class="keyword">Level 17 Skeletal Warrior Minion</span></span>
      </div>
      <div class="item-property">
        <span id="space" data-field="stat.skill.summon_skeleton_warrior" class="s lc"><span>Grants Skill</span> <span class="keyword">Level 9 Skeletal Warrior Minion</span></span>
      </div>
    `;

    const translator = createResultTranslator(BASE_DATA);
    translator.translate(document.body);

    expect(document.getElementById('colon')!.textContent).toBe('賦予技能: 等級 17 骷髏戰士召喚物');
    expect(document.getElementById('colon')!.querySelector('.keyword')?.textContent).toBe(
      '等級 17 骷髏戰士召喚物',
    );
    expect(document.getElementById('space')!.textContent).toBe('賦予技能 等級 9 骷髏戰士召喚物');
    expect(document.getElementById('space')!.querySelector('.keyword')?.textContent).toBe(
      '等級 9 骷髏戰士召喚物',
    );
  });

  it('places merged text outside .keyword even for keyword-only lines and descriptions, while keeping single standalone keywords', () => {
    document.body.innerHTML = `
      <div class="item-property">
        <span id="prop" data-field="es" class="s lc"><span><span class="keyword">Energy Shield</span></span>: <span>54</span></span>
      </div>
      <div class="item-mod">
        <span id="kw-only" data-field="stat.explicit.stat_777777" class="s lc"><span><span class="keyword">Chaos</span> <span class="keyword">Resistance</span></span></span>
      </div>
      <div class="item-popup__desc-text">
        <span id="desc" class="lc"><span class="keyword">Parried</span> enemies take more damage.</span>
      </div>
    `;

    const translator = createResultTranslator(BASE_DATA);
    translator.translate(document.body);

    // 單一獨立關鍵字保留在原本的 .keyword 內
    expect(document.getElementById('prop')!.querySelector('.keyword')?.textContent).toBe(
      '能量護盾',
    );

    // 多關鍵字合併時寫在中間的非 .keyword 文字節點，所有 .keyword 清空
    const kwOnly = document.getElementById('kw-only')!;
    expect(kwOnly.textContent).toBe('混沌抗性');
    expect(Array.from(kwOnly.querySelectorAll('.keyword')).map((el) => el.textContent)).toEqual([
      '',
      '',
    ]);

    const desc = document.getElementById('desc')!;
    expect(desc.textContent).toBe('被招架的敵人承受更多傷害。');
    expect(desc.querySelector('.keyword')?.textContent).toBe('');
  });

  it('keeps collapsed multiline translations before <br> even when only the second line has plain text', () => {
    document.body.innerHTML = `
      <div class="item-mod">
        <span data-field="stat.explicit.stat_888888" class="s lc"><span><span class="keyword">Chaos</span></span><br><span>Hits ignore Resistance</span></span>
      </div>
    `;

    const translator = createResultTranslator(BASE_DATA);
    translator.translate(document.body);

    const field = document.querySelector('[data-field="stat.explicit.stat_888888"]')!;
    const spans = Array.from(field.children).filter((el) => el.tagName === 'SPAN');
    expect(spans.map((el) => el.textContent)).toEqual(['混沌命中無視抗性', '']);
  });
});
