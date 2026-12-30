/** Accuracy and reaction to the player. Bot-versus-bot pacing, weapon
 * damage, aircraft countermeasures and armour are shared by all levels. */
export const opposition=[
  {name:'Recruit',reaction:1.55,spread:1.42,lead:.44,priority:1.36,gunDelay:2.7,missileDelay:11.4},
  {name:'Regular',reaction:1,spread:1,lead:.63,priority:1,gunDelay:1.96,missileDelay:8.66},
  {name:'Veteran',reaction:.73,spread:.79,lead:.83,priority:.67,gunDelay:1.51,missileDelay:7.92},
] as const
export type Opposition=typeof opposition[number]
export const regular=opposition[1]
export function level(value:unknown){
  return typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<opposition.length?value:1
}
