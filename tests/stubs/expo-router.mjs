// Where the app asked the router to go.
export const pushed = [];
export const replaced = [];
export const router = {
  push: (href) => { pushed.push(href); },
  replace: (href) => { replaced.push(href); },
};
