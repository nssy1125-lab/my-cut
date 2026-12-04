declare module '*.css'
declare module '*?url' {
  const url: string
  export default url
}
declare module '*?worker' {
  const make: new () => Worker
  export default make
}
