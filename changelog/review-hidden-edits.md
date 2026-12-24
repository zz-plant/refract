### Fixed
- **`refract review` can finish a page with a hidden edit in it** (#170). Once an administrator hid the text of an edit, the page stayed incomplete on every later run, and its report could not be acknowledged. The readable revisions on either side are now compared with each other, and the report shows the hiding. The page still waits if the hidden edit is the latest one.
