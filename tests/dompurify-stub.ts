// DOMPurify needs a browser window; the test fixtures hold only clean p, br, strong and em, so pass them through.
export default { sanitize: (html: string) => html }
