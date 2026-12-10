// The data sources canvas draws the nested layout only, so ELK (2 MB, the layered layout) is left
// out of the catalog build.
export default class ELK {
  layout(): Promise<never> { return Promise.reject(new Error('the layered layout is not in this build')); }
}
