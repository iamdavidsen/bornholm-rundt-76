"""Race entries shared by Blender, livery, physics measurements and packer."""
MARQUES={
  'sprint':dict(
      team='Lillebælt Sport',model='Lærke S12',numbers=[11,12],drivers=['T. Vester','M. Schou'],
      color='#138880',stripe='#fff4d2',accent='#ffd14d'),
  'muscle':dict(
      team='Copperhead Racing',model='Braddock 430 R',numbers=[55,56],drivers=['J. Harlow','I. Sawyer'],
      color='#c55021',stripe='#211e24',accent='#f5b758')
}
MODELS={
   'sprint':dict(base=24,scale=[.914,.90],span=4.10,track=1.426,rearTrack=1.404,radius=.282,
                 wheelbase=2.12,width=1.71,length=3.48,height=1.40,tyres=[.096,.092]),
   'muscle':dict(base=26,scale=[1.,1.],span=5.34,track=1.626,rearTrack=1.658,radius=.344,
                 wheelbase=2.81,width=2.035,length=4.98,height=1.325,tyres=[.135,.157])
}
ENTRIES=[dict(index=m['base']+i,body=k,driver=MARQUES[k]['drivers'][i],number=MARQUES[k]['numbers'][i],
              **MARQUES[k]) for k,m in MODELS.items() for i in [0,1]]
