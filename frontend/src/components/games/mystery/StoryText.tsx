import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { TableController } from '../types';
import { DialogBox, Emblem } from '../shared/Primitives';

// Public definitions only. Do not identify aliases or connect secret evidence.
const inn = {
  凉城:'江湖客栈所在的城镇。商队往来频繁，从这里出发有通向两座山的驿路。',
  江湖客栈:'孟三春和张金银十年前合开的客栈。客堂两侧是东西厢，穿过廊道便到后庭。',
  客堂:'众人用饭、看账和散席的地方。供桌和报更架也在这里。',
  东厢:'伙计住的那侧厢房，靠近灶间、洗衣处和鸽笼。',
  西厢:'掌柜一家和二掌柜起居的地方。外面有通往后庭的回廊。',
  后庭:'客栈后院。井、石灰道和茅房都在院中，三条廊道可以到达。',
  孟三春:'客栈的大掌柜，今晚的死者。曾和张家兄弟一起创立燕山堂，后来与张金银开店。',
  张金山:'二掌柜张金银的亲弟弟。十年前死在运镖途中，供桌上那杯酒是留给他的。',
  洪长烈:'当年受商户所托护镖的寨主。十年前死在燕矶山。',
  洪二郎:'洪长烈家的少寨主，幼时曾代表父亲商议护镖的事。十年前失踪，至今没有公认的下落。',
  少寨主:'山寨首领的继承人。谈起燕矶山旧事时，指洪二郎。',
  蔡家商号:'蔡思娘父亲经营的商行，曾经出钱请人保护路上的货物。',
  燕山堂:'孟三春与张家兄弟结义后创立的帮派，曾在商路拦截车队、收取过路钱。',
  燕矶山:'旧日商路上的一座山。洪长烈在这一带护镖，十年前两方人马在这里交战。',
  北岭:'凉城另一条驿路通往的地方。留心说话的人究竟指哪座山。',
  失镖案:'十年前一次运货途中，货物失踪，张金山身亡。三天后两方交战。经过一直众说纷纭。',
  失踪的镖:'十年前在山路上失踪的一批货物。镖是托人押送的财货。',
  护镖:'受人雇用，护送钱财或货物平安到达。',
  商契:'商户和护镖人订下的书面约定，会写明谁委托、谁担保。',
  夜明石:'传说中会在暗处发光的一块贵重宝石。',
  玲珑草:'故事里的药草。旧时在燕矶山生活过的人有定期服用的习惯。',
  龙纹刀:'张金银珍藏的长刀，刀背带有龙纹。',
  漏壶:'靠滴水计时的器具。报滴的时刻可以帮助人们回忆先后。',
  封店:'雨夜关门后，五个人一起在封纸上做记号，约定天亮再开门。',
};
const rain = {
  岚汀镇:'故事所在的沿海小镇，许多人参加过《潮信》的拍摄。', 岚汀:'沿海的小镇。码头与影院是当地人最熟悉的两处地方。',
  玉兰影院:'岚汀镇的老电影院，门口有一朵用灯泡拼出的白花。今晚是拆除前最后一场放映。',
  宋延:'玉兰影院的经理。他召集故人来看最后一场电影，却在放映途中死在楼座下。',
  '《潮信》':'1988 年在本镇拍摄的影片。公映时，许多本地参与者的名字没有出现在片尾。',
  八十四秒:'电影公映时被剪掉的那段片尾。对当年的参与者来说，它关系到自己的工作能否得到承认。',
  原版:'剪短之前的电影版本，片尾保留参与者完整的署名。',
  发行版:'当年正式在电影院放映的版本，片尾被缩短了。',
  发行拷贝:'为影院批量印制的放映胶片，内容与发行版相同。', 拷贝:'可以装进放映机播放的一套胶片。',
  底片:'相机拍摄后留下的原始影像。经过显影、定影才方便看清内容。',
  声带:'胶片边缘记录声音的一条窄带。它经过放映机读头时，观众才听到对应的声音。',
  机房:'放映员装片、换卷和接片的小房间，透过观察窗可以看见银幕。',
  楼座:'高于一楼观众席的看台，经楼梯口的门进入。',
  工作牌:'影院职员使用的编号牌。进入楼座需要在门口过牌。',
  寄物柜:'前厅保存随身物品的柜子，由售票员登记。复写联是登记单留下的一份副本。',
  复写联:'填写单据时用复写纸同步留下的一份记录。',
  末卷:'一部电影会分成好几卷胶片。最后一卷包括结局与片尾字幕。',
  旧货商:'收购、典当旧物的人。可以拿物品抵押借钱，日后还钱赎回。',
  试音带:'开场前后用来检查声音设备的录音带，也可能录进附近的动静。',
};
export function StoryText({table,children}:{table:TableController;children:string}) {
  const {game,spec} = table;
  const [word,pick] = useState('');
  const script = game.schema?.script;
  if (!script) return <>{children}</>;
  const terms:Record<string,string> = {...(game.kind === 'inn' ? inn : rain)};
  for (const c of script.cast) terms[c.name] = c.job + '。' + c.bio;
  const names = Object.keys(terms).sort((a,b) => b.length - a.length);
  const fragments = children.split(new RegExp('('+names.join('|')+')','g'));
  const actor = script.cast.find(c => c.name === word);
  const close = () => pick('');
  return <>
    {fragments.map((part,i) => i%2 ?
      <button type="button" className="dr-term" key={i} onClick={() => pick(part)}
        aria-haspopup="dialog" title={'了解'+part}>{part}</button> : part)}
    {word && createPortal(<DialogBox title={word} close={close} variant="dr-definition">
      {actor && <Emblem spec={spec} skill={actor.id}/>}<p>{terms[word]}</p>
    </DialogBox>,document.querySelector('main.gt') ?? document.body)}
  </>;
}
